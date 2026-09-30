import { connectDB, expirePendingPaymentOrders } from "@store/db";
import { logger } from "@store/shared";

import { isCronRequestAuthorized } from "@/lib/api/cronAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Cancel unpaid bank-transfer orders whose stock reservation has expired
 * (`Order.reservationExpiresAt`, default 48h — `ORDER_RESERVATION_HOURS`).
 * Runs through `applyOrderTransition`, so stock, offer usage and redeemed
 * points are all released exactly once.
 *
 * Safe to run as often as you like (hourly is a good default): each order is
 * claimed atomically (`pending-payment` → `cancelled` with the deadline
 * re-checked), so overlapping or repeated runs never cancel twice, and a run
 * with nothing due is a single indexed query.
 */
export async function GET(request: Request) {
	if (!isCronRequestAuthorized(request)) {
		return new Response("Unauthorized", { status: 401 });
	}

	try {
		await connectDB();
		const result = await expirePendingPaymentOrders();
		if (result.cancelled > 0 || result.failed > 0) {
			logger.info(result, "cron/expire-orders: processed expired reservations");
		}
		return Response.json({ ok: true, ...result });
	} catch (error) {
		logger.error({ error }, "cron/expire-orders: failed");
		return Response.json({ ok: false, error: "Expiry run failed" }, { status: 500 });
	}
}
