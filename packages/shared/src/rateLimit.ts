/**
 * Fixed-window rate limiter — per security.md § Rate Limiting.
 *
 * Backing store, first available wins:
 *   1. Redis over REST (`/pipeline`, plain fetch — Upstash or any
 *      Upstash-compatible REST proxy) when `REDIS_REST_URL` +
 *      `REDIS_REST_TOKEN` are set (`UPSTASH_REDIS_REST_URL` /
 *      `UPSTASH_REDIS_REST_TOKEN` are accepted aliases).
 *   2. A registered shared store — each app's `instrumentation.ts` registers
 *      the MongoDB-backed store from `@store/db` via `setRateLimitStore()`, so
 *      counters are shared across instances on any host with zero extra
 *      services. (Registered, not imported: `@store/shared` must not import
 *      `@store/db`.)
 *   3. In-memory Map — when neither is available, and as the fail-open
 *      fallback whenever a shared backend errors or times out. The limiter
 *      never throws.
 *
 * The enforcement contract (key → allowed/denied + Retry-After) is identical
 * across all backends.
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

/** Shared-store calls must never stall a request — fall back to memory fast. */
const SHARED_STORE_TIMEOUT_MS = 1500;
const REDIS_KEY_PREFIX = "rl";

/**
 * Pluggable shared counter store (e.g. MongoDB). `increment` atomically bumps
 * the counter for one fixed window and returns the new count; `clear` drops
 * it. Implementations may throw — the limiter falls back to memory.
 */
export interface RateLimitStore {
	/** Human-readable name for logs, e.g. `mongodb`. */
	readonly name: string;
	increment(bucketId: string, expiresAt: Date): Promise<number>;
	clear(bucketId: string): Promise<void>;
}

/*
 * Registry lives on `globalThis` so the store registered from
 * `instrumentation.ts` is visible to route bundles even if the bundler
 * instantiates this module more than once.
 */
const STORE_REGISTRY_KEY = Symbol.for("store.rateLimit.sharedStore");
type StoreRegistry = { [STORE_REGISTRY_KEY]?: RateLimitStore | null };

/** Register (or with `null`, unregister) the shared fallback store. */
export function setRateLimitStore(store: RateLimitStore | null): void {
	(globalThis as StoreRegistry)[STORE_REGISTRY_KEY] = store;
}

function registeredStore(): RateLimitStore | null {
	return (globalThis as StoreRegistry)[STORE_REGISTRY_KEY] ?? null;
}

interface RedisRestConfig {
	url: string;
	token: string;
}

type RedisPipelineReply = Array<{ result?: unknown; error?: string }>;

let sharedFailureLogged = false;

function redisRestConfig(): RedisRestConfig | null {
	const url = (process.env.REDIS_REST_URL || process.env.UPSTASH_REDIS_REST_URL)?.trim();
	const token = (process.env.REDIS_REST_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN)?.trim();
	if (!url || !token) {
		return null;
	}
	return { url: url.replace(/\/+$/, ""), token };
}

/** Name of the backend `checkRateLimit` will try first (for health checks / logs). */
export function activeRateLimitBackend(): string {
	if (redisRestConfig()) {
		return "redis-rest";
	}
	return registeredStore()?.name ?? "memory";
}

/** Window index + key for the fixed window containing `now`. */
function windowKey(scope: string, key: string, windowMs: number, now: number) {
	const windowIndex = Math.floor(now / windowMs);
	return {
		bucketId: `${REDIS_KEY_PREFIX}:${scope}:${key}:${windowIndex}`,
		windowEndsAt: (windowIndex + 1) * windowMs,
	};
}

async function redisPipeline(config: RedisRestConfig, commands: Array<Array<string | number>>): Promise<RedisPipelineReply> {
	const response = await fetch(`${config.url}/pipeline`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${config.token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(commands),
		cache: "no-store",
		signal: AbortSignal.timeout(SHARED_STORE_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Redis REST responded ${response.status}`);
	}
	const reply = (await response.json()) as RedisPipelineReply;
	if (!Array.isArray(reply) || reply.length !== commands.length) {
		throw new Error("Unexpected Redis REST pipeline reply");
	}
	const failed = reply.find((entry) => entry?.error);
	if (failed?.error) {
		throw new Error(`Redis REST command failed: ${failed.error}`);
	}
	return reply;
}

/** Reject after `ms` so a slow store can't hold the request. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(new Error(`Rate limit store timed out after ${ms}ms`)), ms);
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function logSharedFailure(backend: string, error: unknown) {
	// Log once per instance at warn, then drop to debug so a store outage
	// doesn't flood the logs on every request.
	const context = { backend, error: error instanceof Error ? error.message : String(error) };
	if (sharedFailureLogged) {
		logger.debug(context, "Shared rate limit store unavailable; using in-memory limiter");
		return;
	}
	sharedFailureLogged = true;
	logger.warn(context, "Shared rate limit store unavailable; falling back to in-memory limiter");
}

async function incrementShared(bucketId: string, windowMs: number, windowEndsAt: number): Promise<{ backend: string; count: number } | null> {
	const redis = redisRestConfig();
	if (redis) {
		const [incrReply] = await redisPipeline(redis, [
			["INCR", bucketId],
			["PEXPIRE", bucketId, windowMs],
		]);
		return { backend: "redis-rest", count: Number(incrReply?.result) };
	}
	const store = registeredStore();
	if (store) {
		const count = await withTimeout(store.increment(bucketId, new Date(windowEndsAt)), SHARED_STORE_TIMEOUT_MS);
		return { backend: store.name, count };
	}
	return null;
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

	const now = Date.now();
	const { bucketId, windowEndsAt } = windowKey(options.scope, options.key, options.windowMs, now);
	try {
		const shared = await incrementShared(bucketId, options.windowMs, windowEndsAt);
		if (!shared) {
			return checkMemoryRateLimit(options);
		}
		if (!Number.isFinite(shared.count)) {
			throw new Error(`${shared.backend} increment returned a non-numeric value`);
		}
		if (shared.count > options.max) {
			return { isAllowed: false, retryAfterMs: Math.max(0, windowEndsAt - now), remaining: 0 };
		}
		return { isAllowed: true, retryAfterMs: 0, remaining: Math.max(0, options.max - shared.count) };
	} catch (error) {
		logSharedFailure(activeRateLimitBackend(), error);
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
	if (!windowMs) {
		return;
	}
	const { bucketId } = windowKey(scope, key, windowMs, Date.now());
	try {
		const redis = redisRestConfig();
		if (redis) {
			await redisPipeline(redis, [["DEL", bucketId]]);
			return;
		}
		const store = registeredStore();
		if (store) {
			await withTimeout(store.clear(bucketId), SHARED_STORE_TIMEOUT_MS);
		}
	} catch (error) {
		logSharedFailure(activeRateLimitBackend(), error);
	}
}

/**
 * Default header chain when `CLIENT_IP_HEADER` is unset. Each is set by a
 * common edge/proxy (Vercel, Cloudflare, Fly, nginx); `x-forwarded-for` is
 * last because clients can prepend to it when no proxy rewrites it.
 */
const DEFAULT_CLIENT_IP_HEADERS = ["x-vercel-forwarded-for", "cf-connecting-ip", "fly-client-ip", "x-real-ip", "x-forwarded-for"] as const;

let clientIpHeaderWarningLogged = false;

function firstHeaderValue(headers: Headers, name: string): string | undefined {
	const value = headers.get(name)?.split(",")[0]?.trim();
	return value ? value : undefined;
}

/**
 * Best-effort client IP from any header source (Request or Headers).
 *
 * - `CLIENT_IP_HEADER` set (recommended in production): only that header is
 *   trusted — set it to the one your edge/proxy overwrites, e.g.
 *   `x-vercel-forwarded-for` (Vercel), `cf-connecting-ip` (Cloudflare),
 *   `fly-client-ip` (Fly.io), `x-real-ip` (nginx), `x-forwarded-for`
 *   (a proxy that replaces it).
 * - Unset: the first match from `DEFAULT_CLIENT_IP_HEADERS`, with a one-time
 *   production warning, since a client can spoof headers your host doesn't
 *   overwrite.
 *
 * Falls back to a synthetic value so keying never produces an empty string.
 */
export function getClientIp(source: Request | Headers): string {
	const headers = source instanceof Request ? source.headers : source;
	const trustedHeader = process.env.CLIENT_IP_HEADER?.trim().toLowerCase();
	if (trustedHeader) {
		return firstHeaderValue(headers, trustedHeader) ?? "unknown";
	}
	if (!clientIpHeaderWarningLogged && process.env.NODE_ENV === "production") {
		clientIpHeaderWarningLogged = true;
		logger.warn(
			{ defaults: DEFAULT_CLIENT_IP_HEADERS },
			"CLIENT_IP_HEADER is not set; rate limits trust the first matching default IP header. Set it to your proxy's client-IP header.",
		);
	}
	for (const name of DEFAULT_CLIENT_IP_HEADERS) {
		const value = firstHeaderValue(headers, name);
		if (value) {
			return value;
		}
	}
	return "unknown";
}
