import { after } from "next/server";

import { requireSession } from "@/lib/api/requireSession";
import { hasPermission } from "@/lib/permissions";
import {
	badRequest,
	coerceStoredImage,
	conflict,
	FIELD_LIMITS,
	forbidden,
	isUnconfirmedOrderStatus,
	isValidId,
	noContent,
	notFound,
	ok,
	parseBody,
	parseCourierList,
	resolveWarrantyDays,
	TRACKING_NUMBER_MAX_CHARS,
	UNCONFIRMED_ORDER_STATUSES,
	validateLineSerials,
} from "@store/shared";
import {
	applyOrderDeletionSideEffects,
	applyOrderTransition,
	claimOrderStatusTransition,
	connectDB,
	dispatchStockAlertsForReleasedStock,
	fireOrderEventNotifications,
	getStoreSettings,
	handleMongoError,
	Order,
	ORDER_RETURN_REASONS,
	ORDER_STATUSES,
	Product,
	releaseStock,
	reserveStock,
	type DeliveryMethod,
	type OrderStatus,
	type OrderReturnReason,
	type PaymentMethod,
} from "@store/db";

import { bustAdminCaches, STOREFRONT_TAGS, bustAdminOnlyCaches } from "@/lib/cached";
import { recordActivity } from "@/lib/services/activityLog";
import { toOrderResponse, type OrderLean } from "@/lib/serializers/order";
import { loadOrderCustomerRisk } from "@/lib/orders/orderCustomerRisk";
import { linesMissingSerials, loadSerialRequiredItemIds } from "@/lib/orders/serialRequirements";
import { validateAdminStatusChange } from "@/lib/orders/statusChange";
import { computeCodSurchargeRupees, computeCourierShippingRupees, pointsEarnedFor, pointsToRupees, type StoreSettings } from "@store/shared";

const ALLOWED_STATUSES = new Set<string>(ORDER_STATUSES);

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

/** Admin order DTO + which lines need an IMEI/serial before dispatch. */
async function toOrderResponseWithSerialFlags(doc: OrderLean) {
	const order = toOrderResponse(doc);
	const required = await loadSerialRequiredItemIds(doc.items ?? []).catch(() => new Set<string>());
	return { ...order, items: order.items.map((line) => ({ ...line, requiresSerial: required.has(line.id) })) };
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

	const [serialized, customerRisk] = await Promise.all([toOrderResponseWithSerialFlags(doc), loadOrderCustomerRisk(doc.customerId)]);
	const order = { ...serialized, customerRisk };
	// Bank details for a transfer still to verify — the full amount, or a COD advance.
	if ((doc.payment === "bank-transfer" || (doc.payment === "cod" && (doc.codAdvanceRupees ?? 0) > 0)) && doc.status === "pending-payment") {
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
	/** Required when marking `returned`: `rto` (never delivered) or `customer-return`. */
	returnReason?: unknown;
	courier?: unknown;
	trackingNumber?: unknown;
	/** IMEI / serial per unit, keyed by order line id. */
	itemSerials?: unknown;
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

		const isAttemptingEdit = Boolean(body.items || body.address || body.payment || body.delivery);
		if (isAttemptingEdit && !isUnconfirmedOrderStatus(order.status)) {
			return badRequest("Order details cannot be edited once confirmed.");
		}

		const detailParts: string[] = [];
		const previousStatus = order.status;
		const previousDelivery = order.delivery;
		let itemsChanged = false;
		let paymentOrDeliveryChanged = false;
		let nextStatus: OrderStatus | null = null;

		// IMEI / serial edits apply first so the same request can add the last
		// serial and mark the order dispatched.
		if (Array.isArray(body.itemSerials)) {
			if (order.status === "cancelled" || order.status === "refunded") {
				return badRequest("IMEI / serial numbers can't be changed on a closed order.");
			}
			const seenSerials = new Set<string>();
			for (const entry of body.itemSerials as Array<{ itemId?: unknown; serials?: unknown }>) {
				const itemId = typeof entry?.itemId === "string" ? entry.itemId : "";
				const line = order.items.find((item) => String(item._id) === itemId);
				if (!line) {
					return badRequest("IMEI / serial entry refers to an unknown order line.");
				}
				const rawSerials = Array.isArray(entry.serials) ? entry.serials.filter((value): value is string => typeof value === "string") : [];
				const validated = validateLineSerials(rawSerials, line.quantity);
				if (!validated.ok) {
					return badRequest(`${line.productName}: ${validated.error}`);
				}
				for (const serial of validated.serials) {
					if (seenSerials.has(serial)) {
						return badRequest(`${serial} is entered on more than one line.`);
					}
					seenSerials.add(serial);
				}
				line.serials = validated.serials.length > 0 ? validated.serials : undefined;
			}
			order.markModified("items");
			detailParts.push("IMEI / serials updated");
		}
		if (typeof body.status === "string") {
			if (!ALLOWED_STATUSES.has(body.status)) {
				return badRequest(`Status must be one of: ${ORDER_STATUSES.join(", ")}`);
			}
			const candidate = body.status as OrderStatus;
			const check = validateAdminStatusChange(order, candidate, {
				permissions: { canCancel: hasPermission(actor, "order_cancel"), canRefund: hasPermission(actor, "order_refund") },
				dispatchVideoUrl: typeof body.dispatchVideoUrl === "string" ? body.dispatchVideoUrl : undefined,
				returnReason:
					typeof body.returnReason === "string" && (ORDER_RETURN_REASONS as readonly string[]).includes(body.returnReason) ? (body.returnReason as OrderReturnReason) : null,
				missingSerialLines: candidate === "dispatched" && order.status !== candidate ? linesMissingSerials(order.items, await loadSerialRequiredItemIds(order.items)) : undefined,
			});
			if (check.outcome === "reject") {
				return check.kind === "forbidden" ? forbidden(check.reason) : badRequest(check.reason);
			}
			if (check.outcome === "apply") {
				if (check.returnReason) {
					order.returnReason = check.returnReason;
					detailParts.push(`Return reason → ${check.returnReason === "rto" ? "return to origin" : "customer return"}`);
				}
				nextStatus = candidate;
				detailParts.push(`Status → ${previousStatus} to ${candidate}`);
			}
		}
		if (typeof body.trackingNote === "string") {
			order.trackingNote = body.trackingNote.trim().slice(0, FIELD_LIMITS.operatorNote);
			detailParts.push("Tracking note updated");
		}
		if (typeof body.courier === "string") {
			const courierSlug = body.courier.trim();
			if (courierSlug) {
				const { couriersJson } = await getStoreSettings();
				if (!parseCourierList(couriersJson).some((courier) => courier.slug === courierSlug)) {
					return badRequest("Choose a courier from Settings → Delivery.");
				}
			}
			order.courier = courierSlug || undefined;
			detailParts.push(courierSlug ? `Courier → ${courierSlug}` : "Courier cleared");
		}
		if (typeof body.trackingNumber === "string") {
			order.trackingNumber = body.trackingNumber.trim().slice(0, TRACKING_NUMBER_MAX_CHARS) || undefined;
			detailParts.push("Tracking number updated");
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
							.select({ variants: 1, slug: 1, categorySlug: 1, images: { $slice: 1 } })
							.lean<
								Array<{
									_id: { toString(): string };
									slug?: string;
									categorySlug?: string;
									images?: unknown[];
									variants?: Array<{ _id: { toString(): string }; gradeSlug?: string; warrantyDays?: number }>;
								}>
							>()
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

				// Keep the placement snapshot (warranty, grade, image, link) when the
				// line is unchanged; re-snapshot from the catalog for swapped lines.
				const previousLine = order.items.find((line) => String(line.variantId) === item.variantId);
				const catalogVariant = productDoc?.variants?.find((variant) => variant._id.toString() === item.variantId);
				const snapshot = previousLine
					? {
							warrantyDays: previousLine.warrantyDays,
							gradeSlug: previousLine.gradeSlug,
							gradeLabel: previousLine.gradeLabel,
							imageUrl: previousLine.imageUrl,
							productSlug: previousLine.productSlug,
							categorySlug: previousLine.categorySlug,
							serials: previousLine.serials?.slice(0, quantity),
						}
					: catalogVariant && productDoc
						? {
								warrantyDays: resolveWarrantyDays(catalogVariant),
								gradeSlug: catalogVariant.gradeSlug,
								imageUrl: coerceStoredImage(productDoc.images?.[0])?.variants.thumb,
								productSlug: productDoc.slug,
								categorySlug: productDoc.categorySlug,
							}
						: {};

				newItems.push({
					productId: item.productId,
					variantId: item.variantId,
					productName: String(item.productName ?? "").slice(0, 160),
					variantSummary: String(item.variantSummary ?? "").slice(0, 200),
					unitPriceRupees,
					quantity,
					...snapshot,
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
					{ _id: order._id, status: { $in: [...UNCONFIRMED_ORDER_STATUSES] }, inventoryReserved: true, ...(loadedUpdatedAt ? { updatedAt: loadedUpdatedAt } : {}) },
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
					after(() => dispatchStockAlertsForReleasedStock(toRelease));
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
			const { releasedStock } = await applyOrderTransition({
				order,
				previousStatus,
				nextStatus,
				actor,
			});
			if (releasedStock.length > 0) {
				after(() => dispatchStockAlertsForReleasedStock(releasedStock));
			}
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

		return ok(await toOrderResponseWithSerialFlags(order.toObject() as unknown as OrderLean));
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
		const { releasedStock } = await applyOrderDeletionSideEffects({ order, actor });
		if (releasedStock.length > 0) {
			after(() => dispatchStockAlertsForReleasedStock(releasedStock));
		}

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
