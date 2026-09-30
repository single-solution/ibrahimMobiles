import { connectDB, processNotificationOutbox } from "@store/db";
import { logger } from "@store/shared";

import { withCronRun } from "@/lib/api/cronRun";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Retry failed customer WhatsApp / staff email notifications from the
 * `NotificationOutbox` (5 min → 6 h backoff, 6 tries, then given up and kept
 * 30 days for inspection). Each row is claimed with a lease, so overlapping
 * runs never double-send. Run every 5–15 minutes; a run with nothing due is
 * one indexed query.
 */
export const GET = withCronRun("notifications", async (): Promise<Response> => {
	try {
		await connectDB();
		const result = await processNotificationOutbox();
		if (result.claimed > 0) {
			logger.info(result, "cron/notifications: processed outbox");
		}
		return Response.json({ ok: true, ...result });
	} catch (error) {
		logger.error({ error }, "cron/notifications: failed");
		return Response.json({ ok: false, error: "Notification retry run failed" }, { status: 500 });
	}
});
