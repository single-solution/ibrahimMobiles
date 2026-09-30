/**
 * Fixed-window rate limiter — per security.md § Rate Limiting.
 *
 * Backing store:
 *   - Upstash Redis (REST `/pipeline`, plain fetch) when
 *     `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` are set, so the
 *     counters are shared across every serverless instance.
 *   - In-memory Map otherwise, and as a fail-open fallback whenever Upstash
 *     errors or times out. The limiter never throws.
 *
 * The enforcement contract (key → allowed/denied + Retry-After) is identical
 * across both backends.
 */

interface Bucket {
	/** Number of attempts recorded in the current window. */
	count: number;
	/** Wall-clock millis when the current window started. */
	windowStartedAt: number;
}

interface RateLimitResult {
	isAllowed: boolean;
	/** Milliseconds the caller should wait before retrying (only when denied). */
	retryAfterMs: number;
	/** Remaining attempts inside the current window (informational). */
	remaining: number;
}

interface RateLimitOptions {
	/** Logical bucket name — keeps separate counters for separate flows. */
	scope: string;
	/** Stable identifier (e.g. `${ip}:${email}`) — what we count attempts against. */
	key: string;
	/** Max attempts allowed inside `windowMs`. */
	max: number;
	/** Window length in milliseconds. */
	windowMs: number;
}

import { MS_PER_MINUTE } from "./constants";
import { logger } from "./logger";

const buckets = new Map<string, Bucket>();
let lastSweepAt = 0;
/** Run the GC sweep at most once every 5 minutes. */
const SWEEP_INTERVAL_MS = 5 * MS_PER_MINUTE;
/** Keep a bucket up to this many windows past its last touch — anything
 *  older is provably idle and safe to evict. */
const STALE_WINDOW_MULTIPLIER = 4;

function sweep(now: number, windowMs: number) {
	if (now - lastSweepAt < SWEEP_INTERVAL_MS) {
		return;
	}
	lastSweepAt = now;
	for (const [bucketKey, bucket] of buckets) {
		if (now - bucket.windowStartedAt > windowMs * STALE_WINDOW_MULTIPLIER) {
			buckets.delete(bucketKey);
		}
	}
}

/** Per-instance fallback limiter — used when Upstash is unset or failing. */
function checkMemoryRateLimit(options: RateLimitOptions): RateLimitResult {
	if (!options.key) {
		// No identifier → allow (caller should always pass an IP fallback).
		return { isAllowed: true, retryAfterMs: 0, remaining: options.max };
	}

	const now = Date.now();
	sweep(now, options.windowMs);

	const bucketKey = `${options.scope}::${options.key}`;
	const existing = buckets.get(bucketKey);

	if (!existing || now - existing.windowStartedAt > options.windowMs) {
		buckets.set(bucketKey, { count: 1, windowStartedAt: now });
		return { isAllowed: true, retryAfterMs: 0, remaining: options.max - 1 };
	}

	if (existing.count >= options.max) {
		const retryAfterMs = options.windowMs - (now - existing.windowStartedAt);
		return { isAllowed: false, retryAfterMs, remaining: 0 };
	}

	existing.count += 1;
	return {
		isAllowed: true,
		retryAfterMs: 0,
		remaining: Math.max(0, options.max - existing.count),
	};
}

/** Upstash REST calls must never stall a request — fall back to memory fast. */
const UPSTASH_TIMEOUT_MS = 1500;
const UPSTASH_KEY_PREFIX = "rl";

interface UpstashConfig {
	url: string;
	token: string;
}

type UpstashPipelineReply = Array<{ result?: unknown; error?: string }>;

let upstashFailureLogged = false;

function upstashConfig(): UpstashConfig | null {
	const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
	const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
	if (!url || !token) {
		return null;
	}
	return { url: url.replace(/\/+$/, ""), token };
}

/** Window index + key for the fixed window containing `now`. */
function windowKey(scope: string, key: string, windowMs: number, now: number) {
	const windowIndex = Math.floor(now / windowMs);
	return {
		redisKey: `${UPSTASH_KEY_PREFIX}:${scope}:${key}:${windowIndex}`,
		windowEndsAt: (windowIndex + 1) * windowMs,
	};
}

async function upstashPipeline(config: UpstashConfig, commands: Array<Array<string | number>>): Promise<UpstashPipelineReply> {
	const response = await fetch(`${config.url}/pipeline`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${config.token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(commands),
		cache: "no-store",
		signal: AbortSignal.timeout(UPSTASH_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Upstash responded ${response.status}`);
	}
	const reply = (await response.json()) as UpstashPipelineReply;
	if (!Array.isArray(reply) || reply.length !== commands.length) {
		throw new Error("Unexpected Upstash pipeline reply");
	}
	const failed = reply.find((entry) => entry?.error);
	if (failed?.error) {
		throw new Error(`Upstash command failed: ${failed.error}`);
	}
	return reply;
}

function logUpstashFailure(error: unknown) {
	// Log once per instance at warn, then drop to debug so a Redis outage
	// doesn't flood the logs on every request.
	const context = { error: error instanceof Error ? error.message : String(error) };
	if (upstashFailureLogged) {
		logger.debug(context, "Upstash rate limit unavailable; using in-memory limiter");
		return;
	}
	upstashFailureLogged = true;
	logger.warn(context, "Upstash rate limit unavailable; falling back to in-memory limiter");
}

/**
 * Record an attempt and decide whether to allow it.
 *
 * - Counts increment on every call.
 * - Returns 429-friendly metadata so the caller can attach a `Retry-After`
 *   header.
 * - Never throws: any shared-store failure falls back to the in-memory
 *   limiter for that request.
 */
export async function checkRateLimit(options: RateLimitOptions): Promise<RateLimitResult> {
	if (!options.key) {
		// No identifier → allow (caller should always pass an IP fallback).
		return { isAllowed: true, retryAfterMs: 0, remaining: options.max };
	}
	const config = upstashConfig();
	if (!config) {
		return checkMemoryRateLimit(options);
	}

	const now = Date.now();
	const { redisKey, windowEndsAt } = windowKey(options.scope, options.key, options.windowMs, now);
	try {
		const [incrReply] = await upstashPipeline(config, [
			["INCR", redisKey],
			["PEXPIRE", redisKey, options.windowMs],
		]);
		const count = Number(incrReply?.result);
		if (!Number.isFinite(count)) {
			throw new Error("Upstash INCR returned a non-numeric value");
		}
		if (count > options.max) {
			return { isAllowed: false, retryAfterMs: Math.max(0, windowEndsAt - now), remaining: 0 };
		}
		return { isAllowed: true, retryAfterMs: 0, remaining: Math.max(0, options.max - count) };
	} catch (error) {
		logUpstashFailure(error);
		return checkMemoryRateLimit(options);
	}
}

/**
 * Reset a bucket — call after successful login so the user can keep working.
 * `windowMs` must match the value passed to `checkRateLimit` for the shared
 * store to locate the current window (the in-memory store ignores it).
 */
export async function clearRateLimit(scope: string, key: string, windowMs?: number): Promise<void> {
	buckets.delete(`${scope}::${key}`);
	const config = upstashConfig();
	if (!config || !windowMs) {
		return;
	}
	const { redisKey } = windowKey(scope, key, windowMs, Date.now());
	try {
		await upstashPipeline(config, [["DEL", redisKey]]);
	} catch (error) {
		logUpstashFailure(error);
	}
}

/**
 * Best-effort client IP from any header source (Request or Headers). Prefers
 * Vercel's `x-vercel-forwarded-for` (set by the edge, not spoofable by the
 * client), then `x-real-ip`, then the first `x-forwarded-for` hop; falls back
 * to a synthetic value so keying never produces an empty string.
 */
export function getClientIp(source: Request | Headers): string {
	const headers = source instanceof Request ? source.headers : source;
	const vercelForwardedFor = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
	if (vercelForwardedFor) {
		return vercelForwardedFor;
	}
	const realIp = headers.get("x-real-ip")?.trim();
	if (realIp) {
		return realIp;
	}
	const forwardedFor = headers.get("x-forwarded-for");
	if (forwardedFor) {
		const first = forwardedFor.split(",")[0]?.trim();
		if (first) {
			return first;
		}
	}
	return "unknown";
}
