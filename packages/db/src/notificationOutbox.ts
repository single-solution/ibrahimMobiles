/**
 * Notification outbox — enqueue failed sends, drain them with backoff.
 *
 * Inline senders (`sendCustomerWhatsApp`, `sendOutboundEmail` with
 * `queueOnFailure`) call `enqueueOutboxNotification` after a failed first
 * attempt. `processNotificationOutbox` (cron `/api/cron/notifications`)
 * claims due rows one at a time with a lease, re-sends them with
 * `queueOnFailure: false`, and reschedules or gives up per `outboxBackoff`.
 */

import { logger, maskEmail, maskPhone } from "@store/shared";
import { isCustomerWhatsAppSkip, sendCustomerWhatsApp, sendOutboundEmailDetailed } from "@store/shared/server";

import { NotificationOutbox, type OutboxChannel, type OutboxEmailPayload, type OutboxWhatsAppPayload } from "./models/NotificationOutbox";
import { computeOutboxRetryDelayMs, OUTBOX_FAILED_RETENTION_MS, OUTBOX_LEASE_MS, OUTBOX_SENT_RETENTION_MS } from "./outboxBackoff";

const LAST_ERROR_MAX_CHARS = 300;
const DEFAULT_BATCH_SIZE = 50;

export type EnqueueOutboxInput =
	| { channel: "whatsapp"; kind: string; payload: OutboxWhatsAppPayload; lastError?: string }
	| { channel: "email"; kind: string; payload: OutboxEmailPayload; lastError?: string };

/** Queue a notification whose inline send already failed once (attempts = 1). */
export async function enqueueOutboxNotification(input: EnqueueOutboxInput): Promise<void> {
	const delay = computeOutboxRetryDelayMs(1) ?? 0;
	await NotificationOutbox.create({
		channel: input.channel,
		kind: input.kind.slice(0, 60),
		payload: input.payload,
		status: "pending",
		attempts: 1,
		nextAttemptAt: new Date(Date.now() + delay),
		lastError: input.lastError?.slice(0, LAST_ERROR_MAX_CHARS),
	});
	logger.info({ channel: input.channel, kind: input.kind }, "Notification queued for retry");
}

export interface ProcessOutboxResult {
	claimed: number;
	sent: number;
	rescheduled: number;
	failed: number;
}

type SendOutcome = { ok: true } | { ok: false; error: string; permanent: boolean };

async function sendRow(channel: OutboxChannel, payload: unknown): Promise<SendOutcome> {
	if (channel === "whatsapp") {
		const { phone, text } = (payload ?? {}) as Partial<OutboxWhatsAppPayload>;
		if (!phone || !text) {
			return { ok: false, error: "Malformed WhatsApp payload", permanent: true };
		}
		const result = await sendCustomerWhatsApp({ phone, text, kind: "outbox-retry", queueOnFailure: false });
		if (result.ok) {
			return { ok: true };
		}
		// Toggle turned off / gateway removed since queueing: stop retrying.
		return { ok: false, error: result.error, permanent: isCustomerWhatsAppSkip(result) };
	}
	const email = (payload ?? {}) as Partial<OutboxEmailPayload>;
	if (!email.to || !email.subject || !email.text) {
		return { ok: false, error: "Malformed email payload", permanent: true };
	}
	const result = await sendOutboundEmailDetailed({ to: email.to, subject: email.subject, text: email.text, html: email.html, replyTo: email.replyTo, queueOnFailure: false });
	if (result.ok) {
		return { ok: true };
	}
	return { ok: false, error: result.error, permanent: result.error === "not-configured" };
}

function describeRecipient(channel: OutboxChannel, payload: unknown): string {
	const record = (payload ?? {}) as Record<string, unknown>;
	return channel === "whatsapp" ? maskPhone(typeof record.phone === "string" ? record.phone : "") : maskEmail(typeof record.to === "string" ? record.to : "");
}

/** Drain due outbox rows. Safe to run concurrently — each row is claimed with a lease. */
export async function processNotificationOutbox(options: { now?: Date; limit?: number } = {}): Promise<ProcessOutboxResult> {
	const limit = options.limit ?? DEFAULT_BATCH_SIZE;
	const result: ProcessOutboxResult = { claimed: 0, sent: 0, rescheduled: 0, failed: 0 };

	for (let index = 0; index < limit; index += 1) {
		const now = options.now ?? new Date();
		const row = await NotificationOutbox.findOneAndUpdate(
			{
				status: "pending",
				nextAttemptAt: { $lte: now },
				$or: [{ lockedUntil: { $exists: false } }, { lockedUntil: { $lte: now } }],
			},
			{ $set: { lockedUntil: new Date(now.getTime() + OUTBOX_LEASE_MS) }, $inc: { attempts: 1 } },
			{ sort: { nextAttemptAt: 1, _id: 1 }, new: true },
		).lean();
		if (!row) {
			break;
		}
		result.claimed += 1;

		let outcome: SendOutcome;
		try {
			outcome = await sendRow(row.channel, row.payload);
		} catch (error) {
			outcome = { ok: false, error: error instanceof Error ? error.message : "send crashed", permanent: false };
		}

		const finishedAt = new Date();
		if (outcome.ok) {
			await NotificationOutbox.updateOne(
				{ _id: row._id },
				{ $set: { status: "sent", sentAt: finishedAt, expiresAt: new Date(finishedAt.getTime() + OUTBOX_SENT_RETENTION_MS) }, $unset: { lockedUntil: "" } },
			);
			result.sent += 1;
			continue;
		}

		const delay = outcome.permanent ? null : computeOutboxRetryDelayMs(row.attempts);
		if (delay === null) {
			await NotificationOutbox.updateOne(
				{ _id: row._id },
				{
					$set: { status: "failed", lastError: outcome.error.slice(0, LAST_ERROR_MAX_CHARS), expiresAt: new Date(finishedAt.getTime() + OUTBOX_FAILED_RETENTION_MS) },
					$unset: { lockedUntil: "" },
				},
			);
			result.failed += 1;
			logger.error(
				{ channel: row.channel, kind: row.kind, attempts: row.attempts, recipient: describeRecipient(row.channel, row.payload), error: outcome.error },
				"Notification gave up after retries",
			);
			continue;
		}
		await NotificationOutbox.updateOne(
			{ _id: row._id },
			{ $set: { nextAttemptAt: new Date(finishedAt.getTime() + delay), lastError: outcome.error.slice(0, LAST_ERROR_MAX_CHARS) }, $unset: { lockedUntil: "" } },
		);
		result.rescheduled += 1;
	}
	return result;
}
