/**
 * Order placement — the write side of `POST /api/orders`.
 *
 * Stock reservation (the oversell guard), offer-usage reservation, loyalty
 * debit and the order insert run in one MongoDB transaction. On a standalone
 * dev server (no transactions) the same steps run in sequence and each
 * completed step — and only completed steps — is compensated if a later one
 * fails.
 */

import type { ClientSession, Types } from "mongoose";

import {
	computeCodConfirmationExpiresAt,
	computeReservationExpiresAt,
	Customer,
	decrementOfferUsageCounts,
	incrementOfferUsageCounts,
	isMongoDuplicateKeyErrorOn,
	LoyaltyAccount,
	nextOrderNumberForYear,
	Order as OrderModel,
	releaseStock,
	reserveStock,
	withOptionalTransaction,
	type CustomerAddressAttributes,
	type DeliveryMethod,
	type OrderDoc,
	type OrderStatus,
	type StockLine,
} from "@store/db";
import { conflict, formatCurrencyAmount, logger, UNCONFIRMED_ORDER_STATUSES } from "@store/shared";

import type { PricedOrder, ResolvedItem } from "@/lib/orders/pricing";
import { buildVariantSummary, type PlaceablePaymentMethod, type ResolvedAddressValue } from "@/lib/orders/validation";
import { buildOrderItemSnapshot } from "@/lib/orders/itemSnapshot";

/** Attempts when an order number collides (should never happen with the counter; belt and braces). */
const MAX_ORDER_NUMBER_ATTEMPTS = 3;

/** A business-rule rejection raised mid-placement — aborts the transaction and becomes this response. */
export class PlacementRejected extends Error {
	constructor(readonly response: Response) {
		super("Order placement rejected");
	}
}

export interface ExistingOrderSummary {
	_id: Types.ObjectId;
	orderNumber: string;
	totals: { totalRupees: number };
	pointsEarned: number;
	pointsRedeemed: number;
}

export async function findOrderByIdempotencyKey(customerId: Types.ObjectId | string, idempotencyKey: string) {
	return OrderModel.findOne({ customerId, idempotencyKey }).select("_id orderNumber totals pointsEarned pointsRedeemed").lean<ExistingOrderSummary>();
}

/**
 * Open, not-yet-confirmed orders a customer currently holds (unpaid bank
 * transfers / COD advances and COD orders awaiting staff confirmation) —
 * each one reserves stock, so the storefront caps how many one account holds.
 */
export async function countOpenUnconfirmedOrders(customerId: Types.ObjectId | string): Promise<number> {
	return OrderModel.countDocuments({ customerId, status: { $in: [...UNCONFIRMED_ORDER_STATUSES] } });
}

/**
 * Starting status:
 *   - bank transfer → `pending-payment` (staff verify the transfer);
 *   - COD with an advance → `pending-payment` (advance by bank transfer first);
 *   - plain COD → `awaiting-confirmation` (staff confirm by call / WhatsApp).
 */
export function initialStatusFor(payment: PlaceablePaymentMethod, codAdvanceRupees = 0): OrderStatus {
	if (payment === "cod") {
		return codAdvanceRupees > 0 ? "pending-payment" : "awaiting-confirmation";
	}
	return "pending-payment";
}

export function placementNoteFor(payment: PlaceablePaymentMethod, codAdvanceRupees = 0): string {
	if (payment === "cod") {
		return codAdvanceRupees > 0
			? `Cash on delivery order placed — pay the ${formatCurrencyAmount(codAdvanceRupees)} advance by bank transfer to confirm it; the rest is paid in cash on delivery.`
			: "Cash on delivery order placed — we'll call or WhatsApp you to confirm it.";
	}
	return "Order placed — transfer payment and send screenshot on WhatsApp.";
}

export interface PlaceOrderInput {
	customerId: Types.ObjectId;
	customerSnapshot: { name: string; phoneNumber: string; city: string };
	items: ResolvedItem[];
	delivery: DeliveryMethod;
	payment: PlaceablePaymentMethod;
	address?: ResolvedAddressValue;
	pricing: PricedOrder;
	idempotencyKey: string;
	/** `categorySlug:gradeSlug` → grade label, for the order-line snapshot. */
	gradeLabels?: ReadonlyMap<string, string>;
	/** COD advance due by bank transfer before dispatch (0 / undefined = none). */
	codAdvanceRupees?: number;
	/** Admin `codConfirmationHours` — deadline for staff to confirm a COD order. */
	codConfirmationHours: number;
}

interface PlacementProgress {
	stockReserved: boolean;
	offerUsageReserved: boolean;
	pointsDebited: boolean;
}

/**
 * Place the order atomically. Throws `PlacementRejected` for business-rule
 * failures (sold out, offer exhausted, balance changed) and rethrows any
 * other error — including an idempotency-key duplicate, which the caller
 * turns into "return the winning order".
 */
export async function placeOrder(input: PlaceOrderInput): Promise<OrderDoc> {
	const stockLines: StockLine[] = input.items.map((line) => ({
		productId: line.productDoc._id,
		variantId: line.variant._id,
		quantity: line.quantity,
	}));
	const reservedOfferIds = input.pricing.appliedOfferIds;
	const { pointsRedeemed } = input.pricing;
	const codAdvanceRupees = input.payment === "cod" ? Math.max(0, Math.floor(input.codAdvanceRupees ?? 0)) : 0;
	const initialStatus = initialStatusFor(input.payment, codAdvanceRupees);
	const placementNote = placementNoteFor(input.payment, codAdvanceRupees);

	const attempt = async (session: ClientSession | undefined): Promise<OrderDoc> => {
		const completed: PlacementProgress = { stockReserved: false, offerUsageReserved: false, pointsDebited: false };
		const orderNumber = await nextOrderNumberForYear();
		try {
			const reservation = await reserveStock(stockLines, session);
			if (!reservation.ok) {
				throw new PlacementRejected(conflict("Some items just sold out. Please review your cart and try again."));
			}
			completed.stockReserved = true;

			if (reservedOfferIds.length > 0) {
				const usageOk = await incrementOfferUsageCounts(reservedOfferIds, session);
				if (!usageOk) {
					throw new PlacementRejected(conflict("One or more offers are no longer available. Refresh your cart and try again."));
				}
				completed.offerUsageReserved = true;
			}

			// Debit redeemed points atomically — the `balance >= pointsRedeemed`
			// guard prevents two concurrent checkouts from overspending one balance.
			if (pointsRedeemed > 0) {
				const debited = await LoyaltyAccount.findOneAndUpdate(
					{ customerId: input.customerId, balance: { $gte: pointsRedeemed } },
					{
						$inc: { balance: -pointsRedeemed },
						$push: {
							transactions: {
								kind: "redeem",
								amount: pointsRedeemed,
								occurredAt: new Date(),
								reason: "Redeemed during storefront checkout.",
								orderRef: orderNumber,
							},
						},
					},
					{ session },
				);
				if (!debited) {
					throw new PlacementRejected(conflict("Your loyalty balance changed. Please review your points and try again."));
				}
				completed.pointsDebited = true;
			}

			const placedAt = new Date();
			const { totals } = input.pricing;
			const reservationExpiresAt =
				initialStatus === "pending-payment" ? computeReservationExpiresAt(placedAt) : computeCodConfirmationExpiresAt(placedAt, input.codConfirmationHours);
			const [order] = await OrderModel.create(
				[
					{
						orderNumber,
						customerId: input.customerId,
						customerSnapshot: input.customerSnapshot,
						status: initialStatus,
						items: input.items.map((line) => ({
							productId: line.productDoc._id,
							variantId: line.variant._id,
							productName: line.productDoc.name,
							variantSummary: buildVariantSummary(line.variant),
							unitPriceRupees: line.variant.priceRupees,
							quantity: line.quantity,
							...buildOrderItemSnapshot(line, input.gradeLabels),
							...(line.appliedOfferId
								? {
										appliedOfferId: line.appliedOfferId,
										appliedOfferTitle: line.appliedOfferTitle,
										appliedOfferLockedAt: line.appliedOfferLockedAt ?? placedAt,
									}
								: {}),
						})),
						delivery: input.delivery,
						payment: input.payment,
						address: input.address,
						totals: {
							subtotalRupees: input.pricing.subtotalRupees,
							shippingRupees: totals.shippingRupees,
							discountRupees: totals.offerDiscountRupees,
							paymentSurchargeRupees: totals.paymentSurchargeRupees,
							totalRupees: totals.totalRupees,
						},
						timeline: [{ status: initialStatus, occurredAt: placedAt, note: placementNote }],
						pointsEarned: input.pricing.pointsEarned,
						pointsRedeemed,
						inventoryReserved: true,
						...(reservedOfferIds.length > 0 ? { offerUsageIds: reservedOfferIds } : {}),
						...(reservationExpiresAt ? { reservationExpiresAt } : {}),
						...(codAdvanceRupees > 0 ? { codAdvanceRupees } : {}),
						idempotencyKey: input.idempotencyKey,
						placedAt,
					},
				],
				{ session },
			);
			if (!order) {
				throw new Error("Order insert returned no document.");
			}
			return order;
		} catch (error) {
			if (!session) {
				await compensatePlacement(completed, { customerId: input.customerId, orderNumber, pointsRedeemed, reservedOfferIds, stockLines });
			}
			throw error;
		}
	};

	for (let attemptIndex = 0; attemptIndex < MAX_ORDER_NUMBER_ATTEMPTS; attemptIndex += 1) {
		try {
			return await withOptionalTransaction(attempt);
		} catch (error) {
			if (isMongoDuplicateKeyErrorOn(error, "orderNumber") && attemptIndex + 1 < MAX_ORDER_NUMBER_ATTEMPTS) {
				logger.warn({ attempt: attemptIndex }, "Order number collision — retrying placement");
				continue;
			}
			throw error;
		}
	}
	throw new Error("Failed to allocate a unique order number.");
}

interface PlacementCompensation {
	customerId: Types.ObjectId;
	orderNumber: string;
	pointsRedeemed: number;
	reservedOfferIds: string[];
	stockLines: StockLine[];
}

/** Non-transactional rollback: undo exactly the placement steps that completed. */
async function compensatePlacement(completed: PlacementProgress, context: PlacementCompensation) {
	if (completed.pointsDebited) {
		await LoyaltyAccount.updateOne(
			{ customerId: context.customerId },
			{
				$inc: { balance: context.pointsRedeemed },
				$push: {
					transactions: {
						kind: "adjust",
						amount: context.pointsRedeemed,
						occurredAt: new Date(),
						reason: "Order placement failed — points restored.",
						orderRef: context.orderNumber,
					},
				},
			},
		).catch((error: unknown) => {
			logger.error({ error, orderNumber: context.orderNumber }, "Failed to restore loyalty points after placement failure");
		});
	}
	if (completed.offerUsageReserved) {
		await decrementOfferUsageCounts(context.reservedOfferIds).catch((error: unknown) => {
			logger.error({ error, orderNumber: context.orderNumber }, "Failed to release offer usage after placement failure");
		});
	}
	if (completed.stockReserved) {
		await releaseStock(context.stockLines);
	}
}

/**
 * Profile sync after the order exists, so a failed placement never rewrites
 * the customer's saved name/city/address. Best-effort.
 */
export async function syncCustomerProfileAfterOrder(input: {
	customerId: Types.ObjectId;
	orderNumber: string;
	name: string;
	city: string;
	addresses?: CustomerAddressAttributes[];
}): Promise<void> {
	await Customer.updateOne(
		{ _id: input.customerId },
		{
			name: input.name,
			city: input.city,
			isLoyaltyMember: true,
			...(input.addresses ? { addresses: input.addresses } : {}),
		},
		{ runValidators: true },
	).catch((error: unknown) => {
		logger.warn({ error, orderNumber: input.orderNumber }, "Customer profile sync after order placement failed");
	});
}
