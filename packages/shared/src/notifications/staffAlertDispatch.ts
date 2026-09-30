import { logger } from "../logger";
import { maskEmail } from "../mask";

import { sendOutboundEmail } from "./smtpEmail";

/** Plain-text staff alert to one or more inboxes (deduped upstream). */
export async function dispatchStaffEmailAlerts(input: { recipients: string[]; subject: string; body: string; context?: Record<string, string> }): Promise<void> {
	const unique = [...new Set(input.recipients.map((email) => email.trim()).filter(Boolean))];
	if (!unique.length) {
		return;
	}

	await Promise.all(
		unique.map(async (to) => {
			// Failed sends are queued in the notification outbox and retried by cron.
			const sent = await sendOutboundEmail({ to, subject: input.subject, text: input.body, queueOnFailure: true, kind: "staff-alert" });
			if (!sent) {
				logger.warn({ to: maskEmail(to), ...input.context }, "Staff email alert skipped or failed");
			}
		}),
	);
}
