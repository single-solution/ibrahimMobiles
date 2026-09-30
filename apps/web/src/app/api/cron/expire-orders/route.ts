import { timingSafeEqual } from "node:crypto";

import { connectDB, expirePendingPaymentOrders } from "@store/db";
import { logger } from "@store/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorized(request: Request): boolean {
	const secret = process.env.CRON_SECRET?.trim();
	if (!secret) {
		return false;
	}
	const provided = Buffer.from(request.headers.get("authorization") ?? "");
	const expected = Buffer.from(`Bearer ${secret}`);
	return provided.length === expected.length && timingSafeEqual(provided, expected);
}

/**
 * Cancel unpaid bank-transfer orders whose stock reservation has expired
 * (`Order.reservationExpiresAt`, default 48h — `ORDER_RESERVATION_HOURS`).
 * Runs through `applyOrderTransition`, so stock, offer usage and redeemed
 * points are all released exactly once.
 */
export async function GET(request: Request) {
	if (!isAuthorized(request)) {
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
