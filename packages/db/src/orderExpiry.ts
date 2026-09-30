/**
 * Unpaid-order reservation expiry.
 *
 * Bank-transfer orders reserve stock at placement but stay `pending-payment`
 * until staff verify the transfer. Without a deadline, one account could hold
 * the catalog hostage. Each such order carries `reservationExpiresAt`; the
 * `/api/cron/expire-orders` job cancels the ones past it through the normal
 * transition pipeline (releasing stock, offer usage and redeemed points).
 */

import { logger } from "@store/shared";

import { Order } from "./models";
import { claimOrderStatusTransition } from "./orderStatusClaim";
import { applyOrderTransition, type OrderTransitionActor } from "./orderTransitions";
import { fireOrderEventNotifications } from "./orderEventNotifications";

/** Default hold for an unpaid bank-transfer order. */
export const DEFAULT_ORDER_RESERVATION_HOURS = 48;
/** Upper bound so a typo can't make holds effectively permanent. */
const MAX_ORDER_RESERVATION_HOURS = 24 * 14;
const MS_PER_HOUR = 60 * 60 * 1000;
/** Orders processed per cron run — keeps one invocation well under its time budget. */
const DEFAULT_EXPIRY_BATCH_SIZE = 100;

const SYSTEM_ACTOR: OrderTransitionActor = { id: "system" };

/**
 * Hours an unpaid bank-transfer order holds its stock. Reads
 * `ORDER_RESERVATION_HOURS` (default 48, clamped to 1…336).
 */
export function resolveOrderReservationHours(): number {
	const raw = Number(process.env.ORDER_RESERVATION_HOURS);
	if (!Number.isFinite(raw) || raw <= 0) {
		return DEFAULT_ORDER_RESERVATION_HOURS;
	}
	return Math.min(MAX_ORDER_RESERVATION_HOURS, Math.max(1, raw));
}

/** Expiry timestamp for an order placed at `placedAt`. */
export function computeReservationExpiresAt(placedAt: Date = new Date()): Date {
	return new Date(placedAt.getTime() + resolveOrderReservationHours() * MS_PER_HOUR);
}

export interface ExpirePendingOrdersResult {
	scanned: number;
	cancelled: number;
	failed: number;
}

/** Cancel `pending-payment` orders whose reservation has lapsed. */
export async function expirePendingPaymentOrders(options: { now?: Date; limit?: number } = {}): Promise<ExpirePendingOrdersResult> {
	const now = options.now ?? new Date();
	const limit = options.limit ?? DEFAULT_EXPIRY_BATCH_SIZE;
	const candidates = await Order.find({ status: "pending-payment", reservationExpiresAt: { $lte: now } })
		.sort({ reservationExpiresAt: 1, _id: 1 })
		.limit(limit)
		.select("_id")
		.lean();

	const result: ExpirePendingOrdersResult = { scanned: candidates.length, cancelled: 0, failed: 0 };
	for (const candidate of candidates) {
		try {
			const claimed = await claimOrderStatusTransition({
				orderId: candidate._id,
				fromStatuses: ["pending-payment"],
				toStatus: "cancelled",
				timelineNote: "Cancelled automatically — payment was not received before the reservation expired.",
				// Re-check the deadline inside the claim so an order staff just
				// confirmed (or whose hold was extended) is never cancelled.
				additionalFilter: { reservationExpiresAt: { $lte: now } },
			});
			if (!claimed) {
				continue;
			}
			await applyOrderTransition({
				order: claimed,
				previousStatus: "pending-payment",
				nextStatus: "cancelled",
				actor: SYSTEM_ACTOR,
			});
			result.cancelled += 1;
			await fireOrderEventNotifications({
				event: "cancelled",
				order: claimed,
				previousStatus: "pending-payment",
				nextStatus: "cancelled",
			}).catch((error: unknown) => {
				logger.warn({ error, orderNumber: claimed.orderNumber }, "Expired-order notification failed");
			});
		} catch (error) {
			result.failed += 1;
			logger.error({ error, orderId: String(candidate._id) }, "Failed to expire pending-payment order");
		}
	}
	return result;
}
