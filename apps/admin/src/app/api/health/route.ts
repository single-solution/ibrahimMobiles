/**
 * GET /api/health — liveness + MongoDB reachability for uptime monitors and
 * container health checks (mirrors the storefront's route).
 *
 * `{ ok: true, db: "up" }` (200) or `{ ok: false, db: "down" }` (503).
 * Public (the admin proxy skips `/api`, and this route checks no session),
 * never cached, lightly rate-limited per IP. The DB check is bounded to 3s so
 * a hung cluster can't hold the request open. Reveals nothing but up/down.
 */

import { connectDB } from "@store/db";
import { checkRateLimit, getClientIp, logger, PER_MINUTE_WINDOW_MS, tooManyRequests } from "@store/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEALTH_PER_MINUTE = 30;
const DB_PING_TIMEOUT_MS = 3_000;

const NO_STORE = { "Cache-Control": "no-store" };

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function pingDatabase(): Promise<void> {
	const mongoose = await connectDB();
	const db = mongoose.connection.db;
	if (!db) {
		throw new Error("no database handle");
	}
	await db.admin().command({ ping: 1 });
}

export async function GET(request: Request) {
	const { isAllowed, retryAfterMs } = await checkRateLimit({
		scope: "admin-health",
		key: getClientIp(request),
		max: HEALTH_PER_MINUTE,
		windowMs: PER_MINUTE_WINDOW_MS,
	});
	if (!isAllowed) {
		return tooManyRequests(retryAfterMs, "Too many requests, please try again later.");
	}

	try {
		await withTimeout(pingDatabase(), DB_PING_TIMEOUT_MS);
		return Response.json({ ok: true, db: "up" }, { headers: NO_STORE });
	} catch (error) {
		logger.warn({ error: error instanceof Error ? error.message : String(error) }, "health: database ping failed");
		return Response.json({ ok: false, db: "down" }, { status: 503, headers: NO_STORE });
	}
}
