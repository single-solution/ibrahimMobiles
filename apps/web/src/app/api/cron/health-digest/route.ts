import { buildHealthDigest, collectHealthDigestData, collectStaffEmailRecipients, getIntegrationSettings, getStoreSettings } from "@store/db";
import { logger } from "@store/shared";
import { sendOutboundEmail } from "@store/shared/server";

import { withCronRun } from "@/lib/api/cronRun";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily staff health digest (email to every active team member + the staff /
 * support inboxes): orders stuck in `confirmed` > 24h, awaiting payment /
 * COD confirmation > 24h, low stock (`quantity` ≤ threshold, not
 * `forceOutOfStock`), failed / stuck notifications (outbox), OTP delivery
 * failure rate (daily counters), and scheduled jobs that haven't succeeded in
 * 26h (`CronRun`). Read-only apart from its own `CronRun` row; safe to re-run.
 *
 * `?dryRun=1` returns the digest without emailing (for checking the setup).
 */
export const GET = withCronRun("health-digest", async (request: Request): Promise<Response> => {
	try {
		const [data, settings, integration] = await Promise.all([collectHealthDigestData(), getStoreSettings(), getIntegrationSettings()]);
		const digest = buildHealthDigest(data, settings.siteName?.trim() || "Store");
		const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
		if (dryRun) {
			return Response.json({ ok: true, dryRun: true, alerts: digest.alerts, subject: digest.subject, text: digest.text });
		}

		const recipients = await collectStaffEmailRecipients(integration, settings);
		const results = await Promise.allSettled(recipients.map((to) => sendOutboundEmail({ to, subject: digest.subject, text: digest.text })));
		const sent = results.filter((result) => result.status === "fulfilled" && result.value).length;
		if (recipients.length > 0 && sent === 0) {
			logger.error({ recipients: recipients.length }, "cron/health-digest: no digest email could be sent (check SMTP)");
		}
		logger.info({ alerts: digest.alerts.length, recipients: recipients.length, sent }, "cron/health-digest: sent");
		return Response.json({ ok: true, alerts: digest.alerts.length, recipients: recipients.length, sent });
	} catch (error) {
		logger.error({ error }, "cron/health-digest: failed");
		return Response.json({ ok: false, error: "Health digest failed" }, { status: 500 });
	}
});
