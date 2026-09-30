import { after } from "next/server";

import { requireSession } from "@/lib/api/requireSession";
import { hasPermission } from "@/lib/permissions";
import { badRequest, canTransitionOrderStatus, conflict, FIELD_LIMITS, forbidden, isValidId, noContent, notFound, ok, parseBody } from "@store/shared";
import {
	applyOrderDeletionSideEffects,
	applyOrderTransition,
	claimOrderStatusTransition,
	connectDB,
	fireOrderEventNotifications,
	getStoreSettings,
	handleMongoError,
	Order,
	ORDER_STATUSES,
	Product,
	releaseStock,
	reserveStock,
	type DeliveryMethod,
	type OrderStatus,
	type PaymentMethod,
} from "@store/db";

import { bustAdminCaches, STOREFRONT_TAGS, bustAdminOnlyCaches } from "@/lib/cached";
import { recordActivity } from "@/lib/services/activityLog";
import { toOrderResponse, type OrderLean } from "@/lib/serializers/order";
import { computeCodSurchargeRupees, computeCourierShippingRupees, pointsEarnedFor, pointsToRupees, type StoreSettings } from "@store/shared";

const ALLOWED_STATUSES = new Set<string>(ORDER_STATUSES);
const FULFILLMENT_PATH: OrderStatus[] = ["pending-payment", "confirmed", "packed", "dispatched", "delivered"];

interface StockDeltaLine {
	productId: string;
	variantId: string;
	quantity: number;
}

/** Per-variant difference between the currently held lines and the edited lines. */
function diffStockLines(previous: StockDeltaLine[], next: StockDeltaLine[]): { toReserve: StockDeltaLine[]; toRelease: StockDeltaLine[] } {
	const delta = new Map<string, StockDeltaLine>();
	const bump = (line: StockDeltaLine, sign: 1 | -1) => {
		const key = `${line.productId}:${line.variantId}`;
		const entry = delta.get(key) ?? { productId: line.productId, variantId: line.variantId, quantity: 0 };
		entry.quantity += sign * line.quantity;
		delta.set(key, entry);
	};
	for (const line of previous) {
		bump(line, -1);
	}
	for (const line of next) {
		bump(line, 1);
	}
	const toReserve: StockDeltaLine[] = [];
	const toRelease: StockDeltaLine[] = [];
	for (const entry of delta.values()) {
		if (entry.quantity > 0) {
			toReserve.push(entry);
		} else if (entry.quantity < 0) {
			toRelease.push({ ...entry, quantity: -entry.quantity });
		}
	}
	return { toReserve, toRelease };
}

interface RecomputeTotalsInput {
	items: ReadonlyArray<{ unitPriceRupees: number; quantity: number }>;
	previous: { subtotalRupees: number; shippingRupees: number; discountRupees: number };
	previousDelivery: DeliveryMethod;
	payment: PaymentMethod;
	delivery: DeliveryMethod;
	pointsRedeemed: number;
	settings: Pick<StoreSettings, "codSurchargePercent" | "freeDeliveryThresholdRupees" | "courierFlatFeeRupees">;
}

/**
 * Recompute order totals with the same shared helpers checkout uses
 * (`computeCodSurchargeRupees`, `computeCourierShippingRupees`). Offers are
 * not re-evaluated on an admin edit: the placed offer discount is kept but
 * clamped to the new subtotal, and an offer-granted free shipping is kept.
 */
function recomputeOrderTotals(input: RecomputeTotalsInput) {
	const subtotalRupees = input.items.reduce((acc, item) => acc + item.unitPriceRupees * item.quantity, 0);
	const discountRupees = Math.min(Math.max(0, input.previous.discountRupees ?? 0), subtotalRupees);
	const subtotalAfterOffersRupees = subtotalRupees - discountRupees;
	const previousAfterOffers = Math.max(0, (input.previous.subtotalRupees ?? 0) - (input.previous.discountRupees ?? 0));
	const threshold = Math.max(0, Math.floor(input.settings.freeDeliveryThresholdRupees));
	// A free courier order that wasn't over the free-delivery threshold was made
	// free by an offer — keep honouring it.
	const offerGrantsFreeShipping =
		input.previousDelivery === "courier" &&
		(input.previous.shippingRupees ?? 0) === 0 &&
		(threshold <= 0 || previousAfterOffers < threshold) &&
		input.settings.courierFlatFeeRupees > 0;
	const shippingRupees = computeCourierShippingRupees({
		isCourierDelivery: input.delivery === "courier",
		subtotalAfterOffersRupees,
		freeDeliveryThresholdRupees: input.settings.freeDeliveryThresholdRupees,
		courierFlatFeeRupees: input.settings.courierFlatFeeRupees,
		offerGrantsFreeShipping,
	});
	const paymentSurchargeRupees = input.payment === "cod" ? computeCodSurchargeRupees(subtotalAfterOffersRupees, input.settings.codSurchargePercent) : 0;
	const totalRupees = Math.max(0, subtotalAfterOffersRupees + shippingRupees + paymentSurchargeRupees - pointsToRupees(input.pointsRedeemed));
	return { subtotalRupees, discountRupees, shippingRupees, paymentSurchargeRupees, totalRupees };
}

interface RouteContext {
	params: Promise<{ id: string }>;
}

export async function GET(_request: Request, { params }: RouteContext) {
	const { response } = await requireSession("order_view");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	await connectDB();
	const doc = await Order.findById(id).lean<OrderLean>();
	if (!doc) {
		return notFound("Order not found");
	}

	const order = toOrderResponse(doc);
	if (doc.payment === "bank-transfer" && doc.status === "pending-payment") {
		const store = await getStoreSettings();
		return ok({
			...order,
			bankTransferDetails: {
				bankName: store.bankName,
				bankAccountTitle: store.bankAccountTitle,
				bankAccountNumber: store.bankAccountNumber,
				bankIban: store.bankIban,
			},
		});
	}

	return ok(order);
}

interface OrderUpdateInput {
	status?: unknown;
	trackingNote?: unknown;
	dispatchVideoUrl?: unknown;
	estimatedDeliveryAt?: unknown;
	timelineNote?: unknown;
	items?: { productId: string; variantId: string; productName: string; variantSummary: string; unitPriceRupees: number; quantity: number }[];
	address?: { recipientName: string; phoneNumber: string; city: string; area?: string; street?: string; postalCode?: string };
	payment?: unknown;
	delivery?: unknown;
}

export async function PUT(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("order_update");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	const body = await parseBody<OrderUpdateInput>(request);
	if (body instanceof Response) {
		return body;
	}

	await connectDB();
	try {
		const order = await Order.findById(id);
		if (!order) {
			return notFound("Order not found");
		}

		const HAPPY_PATH = FULFILLMENT_PATH;
		const DISPATCHED_INDEX = 3;

		const currentStatusIndex = HAPPY_PATH.indexOf(order.status);

		const isAttemptingEdit = Boolean(body.items || body.address || body.payment || body.delivery);
		if (isAttemptingEdit && order.status !== "pending-payment") {
			return badRequest("Order details cannot be edited once confirmed.");
		}

		const detailParts: string[] = [];
		const previousStatus = order.status;
		const previousDelivery = order.delivery;
		let itemsChanged = false;
		let paymentOrDeliveryChanged = false;
		let nextStatus: OrderStatus | null = null;

		if (typeof body.status === "string") {
			if (!ALLOWED_STATUSES.has(body.status)) {
				return badRequest(`Status must be one of: ${ORDER_STATUSES.join(", ")}`);
			}
			const candidate = body.status as OrderStatus;

			if (FULFILLMENT_PATH.includes(candidate)) {
				const newStatusIndex = FULFILLMENT_PATH.indexOf(candidate);
				if (currentStatusIndex === -1) {
					return badRequest("A closed order cannot re-enter the fulfillment path.");
				}
				if (newStatusIndex > currentStatusIndex + 1) {
					return badRequest("Fulfillment status can only move forward one step at a time.");
				}
			}

			if (candidate === "returned" && order.status !== "delivered") {
				return badRequest("Only delivered orders can be marked returned.");
			}

			const newStatusIndex = HAPPY_PATH.indexOf(candidate);
			if (currentStatusIndex >= DISPATCHED_INDEX && newStatusIndex !== -1 && newStatusIndex < currentStatusIndex) {
				return badRequest("Status cannot be moved backward once dispatched.");
			}

			if (candidate === "packed") {
				const video = typeof body.dispatchVideoUrl === "string" ? body.dispatchVideoUrl.trim() : order.dispatchVideoUrl;
				if (!video) {
					return badRequest("Dispatch video URL is required when order is packed.");
				}
			}

			if (order.status !== candidate) {
				if (!canTransitionOrderStatus(order.status, candidate)) {
					return badRequest(`An order can't move from ${order.status} to ${candidate}.`);
				}
				if (candidate === "cancelled" && !hasPermission(actor, "order_cancel")) {
					return forbidden("You do not have permission to cancel orders.");
				}
				if (candidate === "refunded" && !hasPermission(actor, "order_refund")) {
					return forbidden("You do not have permission to refund orders.");
				}
				nextStatus = candidate;
				detailParts.push(`Status → ${previousStatus} to ${candidate}`);
			}
		}
		if (typeof body.trackingNote === "string") {
			order.trackingNote = body.trackingNote.trim().slice(0, FIELD_LIMITS.operatorNote);
			detailParts.push("Tracking note updated");
		}
		const DISPATCH_VIDEO_URL_MAX = 1000;
		if (typeof body.dispatchVideoUrl === "string") {
			order.dispatchVideoUrl = body.dispatchVideoUrl.trim().slice(0, DISPATCH_VIDEO_URL_MAX);
			detailParts.push("Dispatch video updated");
		}
		if (body.estimatedDeliveryAt !== undefined) {
			const raw = body.estimatedDeliveryAt;
			const value = typeof raw === "string" && raw.length > 0 ? new Date(raw) : undefined;
			if (value && Number.isNaN(value.getTime())) {
				return badRequest("Invalid estimatedDeliveryAt date.");
			}
			order.estimatedDeliveryAt = value;
			detailParts.push("ETA updated");
		}

		if (Array.isArray(body.items) && body.items.length > 0) {
			const productIds = [...new Set(body.items.map((item) => item.productId).filter((productId) => isValidId(productId)))];
			const productDocs =
				productIds.length > 0
					? await Product.find({ _id: { $in: productIds } })
							.select({ variants: 1 })
							.lean<Array<{ _id: { toString(): string }; variants?: Array<{ _id: { toString(): string } }> }>>()
					: [];
			const productById = new Map(productDocs.map((product) => [product._id.toString(), product]));

			const newItems = [];
			const stockLines: Array<{ productId: string; variantId: string; quantity: number }> = [];
			for (const item of body.items) {
				if (!isValidId(item.productId) || !isValidId(item.variantId)) {
					return badRequest("Each item needs a valid productId and variantId.");
				}
				const unitPriceRupees = Number(item.unitPriceRupees);
				const quantity = Number(item.quantity);
				if (!Number.isFinite(unitPriceRupees) || unitPriceRupees < 0) {
					return badRequest("Item price must be a non-negative number.");
				}
				if (!Number.isInteger(quantity) || quantity < 1) {
					return badRequest("Item quantity must be a whole number of at least 1.");
				}

				const productDoc = productById.get(item.productId);
				if (productDoc) {
					const variantExists = (productDoc.variants ?? []).some((variant) => variant._id.toString() === item.variantId);
					if (!variantExists) {
						return badRequest(`Variant not found for "${item.productName}". Choose a valid catalog variant or remove the line.`);
					}
					stockLines.push({
						productId: item.productId,
						variantId: item.variantId,
						quantity,
					});
				}

				newItems.push({
					productId: item.productId,
					variantId: item.variantId,
					productName: String(item.productName ?? "").slice(0, 160),
					variantSummary: String(item.variantSummary ?? "").slice(0, 200),
					unitPriceRupees,
					quantity,
				});
			}

			if (order.inventoryReserved) {
				// Reserve/release only the per-variant delta so editing a line that
				// holds the last unit doesn't fail (the old flow reserved the full
				// new quantity before releasing the old one).
				const { toReserve, toRelease } = diffStockLines(
					order.items.map((line) => ({ productId: String(line.productId), variantId: String(line.variantId), quantity: line.quantity })),
					stockLines,
				);
				if (toReserve.length > 0) {
					const reservation = await reserveStock(toReserve);
					if (!reservation.ok) {
						return conflict("Not enough stock to apply the edited items.");
					}
				}
				// Conditional write: only apply the new lines if the order is still
				// pending and still holding stock — otherwise a concurrent cancel /
				// confirm already moved the inventory and our delta would be wrong.
				const loadedUpdatedAt = order.get("updatedAt") as Date | undefined;
				const guarded = await Order.updateOne(
					{ _id: order._id, status: "pending-payment", inventoryReserved: true, ...(loadedUpdatedAt ? { updatedAt: loadedUpdatedAt } : {}) },
					{ $set: { items: newItems } },
				);
				if (guarded.matchedCount === 0) {
					if (toReserve.length > 0) {
						await releaseStock(toReserve);
					}
					return conflict("This order was updated by someone else. Refresh and try again.");
				}
				if (toRelease.length > 0) {
					await releaseStock(toRelease);
				}
			}

			order.set("items", newItems);
			itemsChanged = true;

			order.timeline.push({
				status: order.status,
				occurredAt: new Date(),
				note: "Order updated: Items modified.",
			});
			detailParts.push("Items modified");
		}

		if (body.address && typeof body.address === "object") {
			const addressInput = body.address as Record<string, unknown>;
			const recipientName = typeof addressInput.recipientName === "string" ? addressInput.recipientName : "";
			const phoneNumber = typeof addressInput.phoneNumber === "string" ? addressInput.phoneNumber : "";
			const city = typeof addressInput.city === "string" ? addressInput.city : "";
			if (recipientName && phoneNumber && city) {
				order.address = {
					recipientName: recipientName.slice(0, 120),
					phoneNumber: phoneNumber.slice(0, 32),
					city: city.slice(0, 80),
					area: typeof addressInput.area === "string" && addressInput.area ? addressInput.area.slice(0, 120) : undefined,
					street: typeof addressInput.street === "string" && addressInput.street ? addressInput.street.slice(0, 200) : undefined,
					postalCode: typeof addressInput.postalCode === "string" && addressInput.postalCode ? addressInput.postalCode.slice(0, 16) : undefined,
				};
				detailParts.push("Address updated");
			}
		}

		// Online card payments are permanently off — only offline methods are editable.
		if (typeof body.payment === "string" && (["bank-transfer", "cod"] as const).includes(body.payment as "bank-transfer" | "cod")) {
			if (order.payment !== body.payment) {
				const previousPayment = order.payment;
				order.payment = body.payment as PaymentMethod;
				paymentOrDeliveryChanged = true;
				detailParts.push(`Payment → ${previousPayment} to ${body.payment}`);
			}
		}

		if (typeof body.delivery === "string" && ["courier", "pickup"].includes(body.delivery)) {
			if (order.delivery !== body.delivery) {
				const previousDelivery = order.delivery;
				order.delivery = body.delivery as DeliveryMethod;
				paymentOrDeliveryChanged = true;
				detailParts.push(`Delivery → ${previousDelivery} to ${body.delivery}`);
			}
		}

		if (itemsChanged || paymentOrDeliveryChanged) {
			const settings = await getStoreSettings();
			const totals = recomputeOrderTotals({
				items: order.items,
				previous: order.totals,
				previousDelivery,
				payment: order.payment,
				delivery: order.delivery,
				pointsRedeemed: order.pointsRedeemed,
				settings,
			});
			order.totals.subtotalRupees = totals.subtotalRupees;
			order.totals.discountRupees = totals.discountRupees;
			order.totals.shippingRupees = totals.shippingRupees;
			order.totals.paymentSurchargeRupees = totals.paymentSurchargeRupees;
			order.totals.totalRupees = totals.totalRupees;
			order.pointsEarned = pointsEarnedFor(totals.totalRupees, settings.loyaltyEarnPercent);
		}

		if (nextStatus) {
			const claimed = await claimOrderStatusTransition({
				orderId: order._id,
				fromStatuses: [previousStatus],
				toStatus: nextStatus,
				timelineNote: typeof body.timelineNote === "string" ? body.timelineNote.slice(0, FIELD_LIMITS.operatorNote) : undefined,
			});
			if (!claimed) {
				return conflict("This order was updated by someone else. Refresh and try again.");
			}
			order.status = claimed.status;
			order.timeline = claimed.timeline;
			order.markModified("timeline");
		}

		await order.save();

		// Side-effects: stock reservation/release and loyalty credit/reversal.
		// Best-effort — failures are logged but do not roll back the status update,
		// because the human admin is the source of truth for order state.
		if (nextStatus) {
			await applyOrderTransition({
				order,
				previousStatus,
				nextStatus,
				actor,
			});
			const notifyEvent = nextStatus === "cancelled" ? "cancelled" : "status_changed";
			after(() =>
				fireOrderEventNotifications({
					event: notifyEvent,
					order,
					previousStatus,
					nextStatus,
				}).catch(() => undefined),
			);
		}

		await recordActivity({
			actor,
			action: nextStatus ? "status_changed" : "updated",
			resourceType: "order",
			resourceId: id,
			resourceLabel: order.orderNumber,
			detail: detailParts.join(" · ") || undefined,
		});
		// Status changes flip dashboard KPIs (orders-today, sales, pending,
		// dispatched, refunds). Bust the admin cache so the operator sees
		// their action reflected on the very next page load. The storefront
		// only cares when stock moved (item edit on a reserved order, or a
		// transition that reserves/releases inventory).
		if ((itemsChanged && order.inventoryReserved) || nextStatus) {
			bustAdminCaches([STOREFRONT_TAGS.catalog]);
		} else {
			bustAdminOnlyCaches();
		}

		return ok(toOrderResponse(order.toObject() as unknown as OrderLean));
	} catch (error) {
		return handleMongoError(error);
	}
}

/**
 * Hard-delete an order. Used by the admin to clear out test / legacy /
 * accidentally-created orders.
 *
 * Side-effect handling: open orders (pending → dispatched) hold stock, so we
 * first run the `cancelled` transition (releasing reserved stock), then
 * hard-delete the document. Settled orders — delivered, returned, cancelled,
 * refunded — are deleted with no inventory or loyalty side effects.
 *
 * Gated by `order_delete` — only `owner` role today.
 */
export async function DELETE(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("order_delete");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	await connectDB();
	try {
		const order = await Order.findById(id);
		if (!order) {
			return notFound("Order not found");
		}

		const orderNumber = order.orderNumber;
		const previousStatus = order.status;
		// Settled orders (delivered / returned / ever-delivered) are deleted with
		// no side effects — their units were sold and the loyalty ledger is final.
		// Anything else runs the idempotent cancel side effects first so reserved
		// stock isn't leaked.
		const isSettled = previousStatus === "delivered" || previousStatus === "returned" || previousStatus === "cancelled" || previousStatus === "refunded";
		await applyOrderDeletionSideEffects({ order, actor });

		await order.deleteOne();

		await recordActivity({
			actor,
			action: "deleted",
			resourceType: "order",
			resourceId: id,
			resourceLabel: orderNumber,
			detail: `was ${previousStatus}`,
		});
		if (isSettled) {
			bustAdminOnlyCaches();
		} else {
			bustAdminCaches([STOREFRONT_TAGS.catalog]);
		}

		return noContent();
	} catch (error) {
		return handleMongoError(error);
	}
}
