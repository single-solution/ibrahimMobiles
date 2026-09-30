import { createHash } from "node:crypto";

import { LOGIN_FAILURE_RESET_MS, loginLockoutDurationMs, loginLockoutRemainingMs, logger } from "@store/shared";

import { connectDB } from "./connection";
import { AdminLoginThrottle, type AdminLoginThrottleAttributes } from "./models/AdminLoginThrottle";

/**
 * Per-email progressive lockout store for admin sign-in. Every function
 * fails open (logs, returns "not locked") — a DB blip must not lock every
 * admin out; the per-IP+email rate limit still applies.
 */

function throttleId(email: string): string {
	return createHash("sha256").update(`admin-login:${email.trim().toLowerCase()}`).digest("hex");
}

let indexesEnsured: Promise<unknown> | null = null;
async function ready(): Promise<void> {
	await connectDB();
	// `autoIndex` is off in production — create the TTL index once per instance.
	indexesEnsured ??= AdminLoginThrottle.createIndexes().catch((error: unknown) => {
		indexesEnsured = null;
		throw error;
	});
	await indexesEnsured;
}

/** Remaining lock in ms for `email` (0 = may attempt). */
export async function getAdminLoginLockoutMs(email: string, nowMs: number = Date.now()): Promise<number> {
	try {
		await ready();
		const row = await AdminLoginThrottle.findById(throttleId(email)).select({ lockedUntil: 1, failures: 1 }).lean<AdminLoginThrottleAttributes>();
		return loginLockoutRemainingMs(row, nowMs);
	} catch (error) {
		logger.warn({ error: error instanceof Error ? error.message : String(error) }, "admin-login-throttle: lookup failed (fail open)");
		return 0;
	}
}

/** Count one failure; returns the consecutive count and resulting lock (ms). */
export async function recordAdminLoginFailure(email: string, nowMs: number = Date.now()): Promise<{ failures: number; lockMs: number }> {
	try {
		await ready();
		const now = new Date(nowMs);
		const id = throttleId(email);
		// One atomic pipeline update: reset the count when the last failure is
		// older than the quiet period, otherwise increment.
		const row = await AdminLoginThrottle.findOneAndUpdate(
			{ _id: id },
			[
				{
					$set: {
						failures: {
							$cond: [{ $gt: [{ $subtract: [now, { $ifNull: ["$lastFailureAt", new Date(0)] }] }, LOGIN_FAILURE_RESET_MS] }, 1, { $add: [{ $ifNull: ["$failures", 0] }, 1] }],
						},
						lastFailureAt: now,
						expiresAt: new Date(nowMs + LOGIN_FAILURE_RESET_MS),
					},
				},
			],
			{ upsert: true, returnDocument: "after", updatePipeline: true },
		).lean<AdminLoginThrottleAttributes>();
		const failures = row?.failures ?? 1;
		const lockMs = loginLockoutDurationMs(failures);
		if (lockMs > 0) {
			await AdminLoginThrottle.updateOne({ _id: id }, { $set: { lockedUntil: new Date(nowMs + lockMs) } });
		}
		return { failures, lockMs };
	} catch (error) {
		logger.warn({ error: error instanceof Error ? error.message : String(error) }, "admin-login-throttle: record failed (fail open)");
		return { failures: 0, lockMs: 0 };
	}
}

export async function clearAdminLoginFailures(email: string): Promise<void> {
	try {
		await ready();
		await AdminLoginThrottle.deleteOne({ _id: throttleId(email) });
	} catch (error) {
		logger.warn({ error: error instanceof Error ? error.message : String(error) }, "admin-login-throttle: clear failed");
	}
}
