import { logger } from "../logger";

import { sendOutboundEmail } from "./smtpEmail";

/** Plain-text staff alert to one or more inboxes (deduped upstream). */
export async function dispatchStaffEmailAlerts(input: { recipients: string[]; subject: string; body: string; context?: Record<string, string> }): Promise<void> {
	const unique = [...new Set(input.recipients.map((email) => email.trim()).filter(Boolean))];
	if (!unique.length) {
		return;
	}

	await Promise.all(
		unique.map(async (to) => {
			const sent = await sendOutboundEmail({ to, subject: input.subject, text: input.body });
			if (!sent) {
				logger.warn({ to, ...input.context }, "Staff email alert skipped or failed");
			}
		}),
	);
}
