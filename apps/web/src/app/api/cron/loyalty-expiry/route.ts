import { connectDB, expireLoyaltyPoints } from "@store/db";
import { logger } from "@store/shared";

import { withCronRun } from "@/lib/api/cronRun";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Debit loyalty points older than the `loyaltyPointsExpiryMonths` store
 * setting (Admin → Settings → Loyalty; `0` = never, the run is skipped).
 *
 * Safe to run as often as you like (daily is enough): expired lots are
 * computed FIFO from the ledger, so points already debited by an earlier run
 * are never debited again, and each debit is a conditional update that
 * re-reads the account if a checkout or order transition raced it.
 */
export const GET = withCronRun("loyalty-expiry", async (): Promise<Response> => {
	try {
		await connectDB();
		const result = await expireLoyaltyPoints();
		if (result.accountsExpired > 0 || result.failed > 0 || result.truncated) {
			logger.info(result, "cron/loyalty-expiry: processed expired points");
		}
		return Response.json({ ok: true, ...result });
	} catch (error) {
		logger.error({ error }, "cron/loyalty-expiry: failed");
		return Response.json({ ok: false, error: "Loyalty expiry run failed" }, { status: 500 });
	}
});
