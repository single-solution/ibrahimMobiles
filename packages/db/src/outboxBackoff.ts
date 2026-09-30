/**
 * Retry schedule for the notification outbox (pure — unit-tested).
 *
 * Attempt 1 is the inline send that failed and created the row; the worker
 * then retries after 5 min, 15 min, 1 h, 3 h and 6 h before giving up.
 */

const MS_PER_MINUTE = 60_000;

/** Delay before the retry that follows `attempts` failed tries (1-based). */
const OUTBOX_RETRY_DELAYS_MS = [5 * MS_PER_MINUTE, 15 * MS_PER_MINUTE, 60 * MS_PER_MINUTE, 180 * MS_PER_MINUTE, 360 * MS_PER_MINUTE] as const;

/** Total tries (inline send + worker retries) before a row is marked failed. */
export const OUTBOX_MAX_ATTEMPTS = OUTBOX_RETRY_DELAYS_MS.length + 1;

/** Claim lease — longer than one send's worst case (SMTP / gateway timeouts ≤ 12s). */
export const OUTBOX_LEASE_MS = 2 * MS_PER_MINUTE;

/** Sent rows are kept a week for debugging, failed ones a month. */
export const OUTBOX_SENT_RETENTION_MS = 7 * 24 * 60 * MS_PER_MINUTE;
export const OUTBOX_FAILED_RETENTION_MS = 30 * 24 * 60 * MS_PER_MINUTE;

/** Backoff after `attempts` failures, or null when the row should be given up. */
export function computeOutboxRetryDelayMs(attempts: number): number | null {
	if (!Number.isFinite(attempts) || attempts < 1) {
		return OUTBOX_RETRY_DELAYS_MS[0];
	}
	if (attempts >= OUTBOX_MAX_ATTEMPTS) {
		return null;
	}
	return OUTBOX_RETRY_DELAYS_MS[Math.floor(attempts) - 1] ?? null;
}
