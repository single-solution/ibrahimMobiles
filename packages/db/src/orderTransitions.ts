/**
 * Order status transitions — stock, offer-usage and loyalty side effects.
 * Shared by admin, storefront cancel and the reservation-expiry cron.
 *
 * Every side effect is idempotent per order and independent of the previous
 * status:
 *
 *   - A per-order flag (`inventoryReserved`, `offerUsageReleased`,
 *     `loyaltyEarnCredited`, `loyaltyEarnReversed`, `loyaltyRedeemRefunded`)
 *     is claimed atomically on the Order *before* the change it guards, and
 *     un-claimed if the change fails.
 *   - Loyalty balance changes are atomic `$inc`s whose filter also requires
 *     that the ledger does not already hold the matching transaction for this
 *     order (`orderRef`), so legacy orders without flags are still protected
 *     against double credit / reversal / refund.
 *
 * Stock: an order holds stock from placement until it is cancelled/refunded
 * (released) or delivered (consumed — the flag is cleared, nothing returns to
 * the pool). Delivered or returned goods are never auto-restocked; staff
 * restock a returned device by hand after inspection.
 */

import mongoose, { type Types } from "mongoose";

import { isUnconfirmedOrderStatus, logger } from "@store/shared";

import { Customer, LoyaltyAccount, Order, type OrderDoc, type OrderStatus } from "./models";
import { releaseStock, type StockLine } from "./inventory";
import { releaseOfferUsageForOrder } from "./offerUsage";

const STOCK_RELEASE_STATUSES: OrderStatus[] = ["cancelled", "refunded", "returned"];
const OFFER_USAGE_RELEASE_STATUSES: OrderStatus[] = ["cancelled", "refunded"];
const LOYALTY_CREDITED_STATUSES: OrderStatus[] = ["delivered"];
const LOYALTY_REVERSED_STATUSES: OrderStatus[] = ["cancelled", "refunded", "returned"];
const REDEEM_REFUND_STATUSES: OrderStatus[] = ["cancelled", "refunded", "returned"];
/** Statuses whose goods have left the store — deleting them must not touch stock or points. */
const FULFILLED_STATUSES: OrderStatus[] = ["delivered", "returned"];

/** Optimistic-concurrency retries for the capped earn reversal. */
const MAX_REVERSAL_ATTEMPTS = 5;

const EARN_REASON_PREFIX = "Earned on order ";
const EARN_REVERSAL_REASON_PATTERN = "^Reversed for ";
const REDEEM_REFUND_REASON_PATTERN = "^Redeemed points refunded";

export interface OrderTransitionActor {
	/** Staff user / customer id; non-ObjectId ids (e.g. "system") are not recorded on ledger entries. */
	id: string;
}

interface TransitionOptions {
	order: OrderDoc;
	/** Kept for call-site compatibility; side effects never depend on it. */
	previousStatus: OrderStatus;
	nextStatus: OrderStatus;
	actor: OrderTransitionActor;
}

export interface OrderTransitionResult {
	/**
	 * Lines this transition put back into variant stock (empty when nothing
	 * was released). Pass them to `dispatchStockAlertsForReleasedStock` from
	 * `after()` / the end of a cron batch so back-in-stock alerts go out.
	 */
	releasedStock: StockLine[];
}

export async function applyOrderTransition(options: TransitionOptions): Promise<OrderTransitionResult> {
	const { order, previousStatus, nextStatus, actor } = options;
	if (previousStatus === nextStatus) {
		return { releasedStock: [] };
	}
	return applySideEffectsForStatus(order, nextStatus, actor);
}

/**
 * Side effects to run before hard-deleting an order (admin DELETE). Delivered
 * and returned orders are left untouched — the goods are gone and the points
 * were legitimately earned/settled — every other order is unwound as if it
 * had been cancelled (release stock + offer usage, refund redeemed points,
 * reverse any earned points). Safe to call on already-cancelled/refunded
 * orders: every step is idempotent.
 */
export async function applyOrderDeletionSideEffects(options: { order: OrderDoc; actor: OrderTransitionActor }): Promise<OrderTransitionResult> {
	const { order, actor } = options;
	if (FULFILLED_STATUSES.includes(order.status) || hasBeenDelivered(order)) {
		return { releasedStock: [] };
	}
	return applySideEffectsForStatus(order, "cancelled", actor);
}

/**
 * Return reserved stock for every order still holding it — used by the admin
 * "delete all orders" cleanup. Skips delivered/returned orders (their stock
 * was consumed) and clears each order's flag before releasing so a re-run
 * never double-restocks.
 */
export async function releaseReservedInventoryForAllOrders(): Promise<number> {
	const reservedOrders = await Order.find({ inventoryReserved: true }).select("_id status timeline items").lean();
	let released = 0;
	for (const order of reservedOrders) {
		const delivered = FULFILLED_STATUSES.includes(order.status) || (order.timeline ?? []).some((entry) => entry.status === "delivered");
		const claimed = await Order.findOneAndUpdate({ _id: order._id, inventoryReserved: true }, { $set: { inventoryReserved: false } }).lean();
		if (!claimed || delivered) {
			continue;
		}
		const lines = (order.items ?? []).map((line) => ({
			productId: line.productId,
			variantId: line.variantId,
			quantity: line.quantity,
		}));
		if (lines.length > 0) {
			await releaseStock(lines);
			released += 1;
		}
	}
	return released;
}

async function applySideEffectsForStatus(order: OrderDoc, nextStatus: OrderStatus, actor: OrderTransitionActor): Promise<OrderTransitionResult> {
	let releasedStock: StockLine[] = [];
	if (!isUnconfirmedOrderStatus(nextStatus) && order.reservationExpiresAt) {
		await Order.updateOne({ _id: order._id }, { $unset: { reservationExpiresAt: "" } }).catch((error: unknown) => {
			logger.warn({ error, orderNumber: order.orderNumber }, "Failed to clear reservation expiry");
		});
		order.reservationExpiresAt = undefined;
	}

	if (nextStatus === "delivered") {
		await consumeReservedInventory(order);
	}
	if (STOCK_RELEASE_STATUSES.includes(nextStatus)) {
		releasedStock = await releaseStockForOrder(order, nextStatus);
	}
	if (OFFER_USAGE_RELEASE_STATUSES.includes(nextStatus)) {
		await releaseOfferUsageForOrder(order._id);
	}
	if (LOYALTY_CREDITED_STATUSES.includes(nextStatus)) {
		await creditEarnedPoints(order, actor);
	}
	if (LOYALTY_REVERSED_STATUSES.includes(nextStatus)) {
		await reverseEarnedPoints(order, nextStatus, actor);
	}
	if (REDEEM_REFUND_STATUSES.includes(nextStatus)) {
		await refundRedeemedPoints(order, nextStatus, actor);
	}
	if (nextStatus === "returned" && order.returnReason === "rto") {
		await countReturnToOrigin(order);
	}
	return { releasedStock };
}

/**
 * Return-to-origin: the parcel came back undelivered. Bump the customer's
 * `returnToOriginCount` exactly once per order (claimed via `rtoCounted`) —
 * it drives the admin RTO flag and the optional "require COD advance" rule.
 */
async function countReturnToOrigin(order: OrderDoc) {
	const claimed = await Order.findOneAndUpdate({ _id: order._id, returnReason: "rto", rtoCounted: { $ne: true } }, { $set: { rtoCounted: true } }).lean();
	if (!claimed) {
		return;
	}
	order.rtoCounted = true;
	try {
		await Customer.updateOne({ _id: order.customerId }, { $inc: { returnToOriginCount: 1 } });
	} catch (error) {
		await Order.updateOne({ _id: order._id }, { $unset: { rtoCounted: "" } }).catch(() => undefined);
		order.rtoCounted = undefined;
		logger.error({ error, orderNumber: order.orderNumber }, "Failed to count return-to-origin for customer");
	}
}

function hasBeenDelivered(order: Pick<OrderDoc, "status" | "timeline" | "loyaltyEarnCredited">): boolean {
	return order.status === "delivered" || order.status === "returned" || order.loyaltyEarnCredited === true || (order.timeline ?? []).some((entry) => entry.status === "delivered");
}

function recordedBy(actor: OrderTransitionActor): Types.ObjectId | undefined {
	return mongoose.isValidObjectId(actor.id) ? new mongoose.Types.ObjectId(actor.id) : undefined;
}

/** Delivered: the reserved units were sold — drop the hold without restocking. */
async function consumeReservedInventory(order: OrderDoc) {
	const claimed = await Order.findOneAndUpdate({ _id: order._id, inventoryReserved: true }, { $set: { inventoryReserved: false } }).lean();
	if (claimed) {
		order.inventoryReserved = false;
	}
}

async function releaseStockForOrder(order: OrderDoc, nextStatus: OrderStatus): Promise<StockLine[]> {
	const claimed = await Order.findOneAndUpdate({ _id: order._id, inventoryReserved: true }, { $set: { inventoryReserved: false } }).lean();
	if (!claimed) {
		return [];
	}
	order.inventoryReserved = false;

	// Legacy delivered orders may still carry `inventoryReserved: true` — the
	// flag is cleared above, but sold/returned goods are never auto-restocked.
	if (nextStatus === "returned" || hasBeenDelivered(claimed as unknown as OrderDoc)) {
		return [];
	}

	const lines: StockLine[] = order.items.map((line) => ({
		productId: line.productId,
		variantId: line.variantId,
		quantity: line.quantity,
	}));
	await releaseStock(lines);
	return lines;
}

async function creditEarnedPoints(order: OrderDoc, actor: OrderTransitionActor) {
	if (order.pointsEarned <= 0) {
		return;
	}
	const claimed = await Order.findOneAndUpdate({ _id: order._id, loyaltyEarnCredited: { $ne: true } }, { $set: { loyaltyEarnCredited: true } }).lean();
	if (!claimed) {
		return;
	}
	order.loyaltyEarnCredited = true;

	try {
		await LoyaltyAccount.updateOne(
			{ customerId: order.customerId },
			{
				$setOnInsert: {
					customerId: order.customerId,
					balance: 0,
					lifetimeEarned: 0,
					pendingFromShipping: 0,
				},
			},
			{ upsert: true },
		);
		await LoyaltyAccount.updateOne(
			{
				customerId: order.customerId,
				transactions: { $not: { $elemMatch: { kind: "earn", orderRef: order.orderNumber } } },
			},
			{
				$inc: { balance: order.pointsEarned, lifetimeEarned: order.pointsEarned },
				$push: {
					transactions: {
						kind: "earn",
						amount: order.pointsEarned,
						reason: `${EARN_REASON_PREFIX}${order.orderNumber}`,
						orderRef: order.orderNumber,
						recordedByUserId: recordedBy(actor),
						occurredAt: new Date(),
					},
				},
			},
		);
	} catch (error) {
		await Order.updateOne({ _id: order._id }, { $unset: { loyaltyEarnCredited: "" } }).catch(() => undefined);
		order.loyaltyEarnCredited = undefined;
		logger.error({ error, orderNumber: order.orderNumber }, "Failed to credit loyalty points for delivered order");
	}
}

async function reverseEarnedPoints(order: OrderDoc, nextStatus: OrderStatus, actor: OrderTransitionActor) {
	if (order.pointsEarned <= 0) {
		return;
	}
	const fresh = await Order.findById(order._id).select("status timeline loyaltyEarnCredited").lean();
	if (!fresh || !hasBeenDelivered(fresh as unknown as OrderDoc)) {
		return;
	}
	const claimed = await Order.findOneAndUpdate({ _id: order._id, loyaltyEarnReversed: { $ne: true } }, { $set: { loyaltyEarnReversed: true } }).lean();
	if (!claimed) {
		return;
	}
	order.loyaltyEarnReversed = true;

	// Only reverse when the ledger shows this order's earn and no prior reversal.
	const reversibleGuard = {
		$and: [
			{ transactions: { $elemMatch: { kind: "earn", orderRef: order.orderNumber } } },
			{ transactions: { $not: { $elemMatch: { orderRef: order.orderNumber, reason: { $regex: EARN_REVERSAL_REASON_PATTERN } } } } },
		],
	};

	try {
		for (let attempt = 0; attempt < MAX_REVERSAL_ATTEMPTS; attempt += 1) {
			const account = await LoyaltyAccount.findOne({ customerId: order.customerId, ...reversibleGuard })
				.select("_id balance")
				.lean<{ _id: Types.ObjectId; balance: number }>();
			if (!account) {
				return;
			}
			// Points already spent can't be clawed back below zero — reverse what's left.
			const reversal = Math.max(0, Math.min(account.balance, order.pointsEarned));
			const result = await LoyaltyAccount.updateOne(
				{ _id: account._id, balance: account.balance, ...reversibleGuard },
				{
					$inc: { balance: -reversal },
					$push: {
						transactions: {
							kind: "adjust",
							amount: -reversal,
							reason: `Reversed for ${nextStatus} order ${order.orderNumber}`,
							orderRef: order.orderNumber,
							recordedByUserId: recordedBy(actor),
							occurredAt: new Date(),
						},
					},
				},
			);
			if (result.modifiedCount === 1) {
				return;
			}
			// Balance moved under us — re-read and retry.
		}
		throw new Error("Loyalty balance kept changing during earn reversal.");
	} catch (error) {
		await Order.updateOne({ _id: order._id }, { $unset: { loyaltyEarnReversed: "" } }).catch(() => undefined);
		order.loyaltyEarnReversed = undefined;
		logger.error({ error, orderNumber: order.orderNumber }, "Failed to reverse earned loyalty points during order transition");
	}
}

async function refundRedeemedPoints(order: OrderDoc, nextStatus: OrderStatus, actor: OrderTransitionActor) {
	if (order.pointsRedeemed <= 0) {
		return;
	}
	const claimed = await Order.findOneAndUpdate({ _id: order._id, loyaltyRedeemRefunded: { $ne: true } }, { $set: { loyaltyRedeemRefunded: true } }).lean();
	if (!claimed) {
		return;
	}
	order.loyaltyRedeemRefunded = true;

	try {
		// Refund only a debit the ledger actually recorded for this order, and
		// only once (legacy per-status refund reasons share the same prefix).
		const result = await LoyaltyAccount.updateOne(
			{
				customerId: order.customerId,
				$and: [
					{ transactions: { $elemMatch: { kind: "redeem", orderRef: order.orderNumber } } },
					{ transactions: { $not: { $elemMatch: { orderRef: order.orderNumber, reason: { $regex: REDEEM_REFUND_REASON_PATTERN } } } } },
				],
			},
			{
				$inc: { balance: order.pointsRedeemed },
				$push: {
					transactions: {
						kind: "adjust",
						amount: order.pointsRedeemed,
						reason: `Redeemed points refunded for ${nextStatus} order ${order.orderNumber}`,
						orderRef: order.orderNumber,
						recordedByUserId: recordedBy(actor),
						occurredAt: new Date(),
					},
				},
			},
		);
		if (result.matchedCount === 0) {
			logger.info({ customerId: order.customerId.toString(), orderNumber: order.orderNumber }, "Skipping redeem refund — no matching debit or already refunded");
		}
	} catch (error) {
		await Order.updateOne({ _id: order._id }, { $unset: { loyaltyRedeemRefunded: "" } }).catch(() => undefined);
		order.loyaltyRedeemRefunded = undefined;
		logger.error({ error, orderNumber: order.orderNumber }, "Failed to refund redeemed loyalty points during order transition");
	}
}
