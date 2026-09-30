/**
 * Auth for scheduled-job endpoints (`/api/cron/*`).
 *
 * Host-agnostic: any scheduler (Vercel Cron, GitHub Actions
 * `scheduled-jobs.yml`, system cron via `scripts/run-cron.mjs`, a platform
 * job runner) calls the route over plain HTTP with
 * `Authorization: Bearer $CRON_SECRET`. Without `CRON_SECRET` every call is
 * rejected.
 */

import { createHash, timingSafeEqual } from "node:crypto";

export function isCronRequestAuthorized(request: Request): boolean {
	const secret = process.env.CRON_SECRET?.trim();
	if (!secret) {
		return false;
	}
	const authHeader = request.headers.get("authorization") ?? "";
	// Constant-time compare on fixed-length digests so neither the secret's
	// content nor its length leaks through response timing.
	const digest = (value: string) => createHash("sha256").update(value).digest();
	return timingSafeEqual(digest(authHeader), digest(`Bearer ${secret}`));
}
