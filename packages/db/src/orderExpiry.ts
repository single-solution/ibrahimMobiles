/**
 * Unpaid-order reservation expiry.
 *
 * Bank-transfer orders reserve stock at placement but stay `pending-payment`
 * until staff verify the transfer. Without a deadline, one account could hold
 * the catalog hostage. Each such order carries `reservationExpiresAt`; the
 * `/api/cron/expire-orders` job cancels the ones past it through the normal
 * transition pipeline (releasing stock, offer usage and redeemed points).
 *
 * Cash-on-delivery orders waiting for staff confirmation
 * (`awaiting-confirmation`) carry the same deadline, set from the admin
 * `codConfirmationHours` setting (default 24, 0 = never) — the same cron
 * cancels unconfirmed COD orders so a no-show customer never locks stock.
 */

import { logger, resolveCodConfirmationHours, UNCONFIRMED_ORDER_STATUSES } from "@store/shared";

import { Order, type OrderStatus } from "./models";
import { claimOrderStatusTransition } from "./orderStatusClaim";
import { applyOrderTransition, type OrderTransitionActor } from "./orderTransitions";
import { fireOrderEventNotifications } from "./orderEventNotifications";
import type { StockLine } from "./inventory";
import { dispatchStockAlertsForReleasedStock } from "./stockAlerts";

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

/**
 * Confirmation deadline for a COD order placed at `placedAt`, from the admin
 * `codConfirmationHours` setting. `undefined` when auto-expiry is off (0).
 */
export function computeCodConfirmationExpiresAt(placedAt: Date, codConfirmationHours: number): Date | undefined {
	const hours = resolveCodConfirmationHours(codConfirmationHours);
	if (hours <= 0) {
		return undefined;
	}
	return new Date(placedAt.getTime() + hours * MS_PER_HOUR);
}

const EXPIRY_NOTES: Record<(typeof UNCONFIRMED_ORDER_STATUSES)[number], string> = {
	"pending-payment": "Cancelled automatically — payment was not received before the reservation expired.",
	"awaiting-confirmation": "Cancelled automatically — the cash-on-delivery order was not confirmed in time.",
};

export interface ExpirePendingOrdersResult {
	scanned: number;
	cancelled: number;
	failed: number;
}

/** Cancel unconfirmed (`pending-payment` / `awaiting-confirmation`) orders whose reservation has lapsed. */
export async function expirePendingPaymentOrders(options: { now?: Date; limit?: number } = {}): Promise<ExpirePendingOrdersResult> {
	const now = options.now ?? new Date();
	const limit = options.limit ?? DEFAULT_EXPIRY_BATCH_SIZE;
	const candidates = await Order.find({ status: { $in: [...UNCONFIRMED_ORDER_STATUSES] }, reservationExpiresAt: { $lte: now } })
		.sort({ reservationExpiresAt: 1, _id: 1 })
		.limit(limit)
		.select("_id status")
		.lean<Array<{ _id: unknown; status: OrderStatus }>>();

	const result: ExpirePendingOrdersResult = { scanned: candidates.length, cancelled: 0, failed: 0 };
	const releasedStock: StockLine[] = [];
	for (const candidate of candidates) {
		try {
			const fromStatus = candidate.status === "awaiting-confirmation" ? "awaiting-confirmation" : "pending-payment";
			const claimed = await claimOrderStatusTransition({
				orderId: String(candidate._id),
				fromStatuses: [fromStatus],
				toStatus: "cancelled",
				timelineNote: EXPIRY_NOTES[fromStatus],
				// Re-check the deadline inside the claim so an order staff just
				// confirmed (or whose hold was extended) is never cancelled.
				additionalFilter: { reservationExpiresAt: { $lte: now } },
			});
			if (!claimed) {
				continue;
			}
			const transition = await applyOrderTransition({
				order: claimed,
				previousStatus: fromStatus,
				nextStatus: "cancelled",
				actor: SYSTEM_ACTOR,
			});
			releasedStock.push(...transition.releasedStock);
			result.cancelled += 1;
			await fireOrderEventNotifications({
				event: "cancelled",
				order: claimed,
				previousStatus: fromStatus,
				nextStatus: "cancelled",
			}).catch((error: unknown) => {
				logger.warn({ error, orderNumber: claimed.orderNumber }, "Expired-order notification failed");
			});
		} catch (error) {
			result.failed += 1;
			logger.error({ error, orderId: String(candidate._id) }, "Failed to expire unconfirmed order");
		}
	}
	// Back-in-stock alerts for the units the expired holds returned (one pass per product).
	await dispatchStockAlertsForReleasedStock(releasedStock);
	return result;
}
