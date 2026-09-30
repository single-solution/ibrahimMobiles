import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { activeRateLimitBackend, checkRateLimit, clearRateLimit, getClientIp, setRateLimitStore, type RateLimitStore } from "./rateLimit";

let scopeCounter = 0;
function uniqueScope(): string {
	scopeCounter += 1;
	return `test-scope-${scopeCounter}`;
}

function stubNoRedis() {
	vi.stubEnv("REDIS_REST_URL", "");
	vi.stubEnv("REDIS_REST_TOKEN", "");
	vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
	vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
}

describe("checkRateLimit (in-memory backend)", () => {
	beforeEach(() => {
		stubNoRedis();
		setRateLimitStore(null);
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	});

	it("allows up to max then denies with a retry-after", async () => {
		const scope = uniqueScope();
		const options = { scope, key: "1.2.3.4", max: 3, windowMs: 60_000 };
		expect((await checkRateLimit(options)).remaining).toBe(2);
		expect((await checkRateLimit(options)).isAllowed).toBe(true);
		expect((await checkRateLimit(options)).isAllowed).toBe(true);
		const denied = await checkRateLimit(options);
		expect(denied.isAllowed).toBe(false);
		expect(denied.remaining).toBe(0);
		expect(denied.retryAfterMs).toBeGreaterThan(0);
		expect(denied.retryAfterMs).toBeLessThanOrEqual(60_000);
	});

	it("keeps separate counters per key and per scope", async () => {
		const scope = uniqueScope();
		await checkRateLimit({ scope, key: "a", max: 1, windowMs: 60_000 });
		expect((await checkRateLimit({ scope, key: "a", max: 1, windowMs: 60_000 })).isAllowed).toBe(false);
		expect((await checkRateLimit({ scope, key: "b", max: 1, windowMs: 60_000 })).isAllowed).toBe(true);
		expect((await checkRateLimit({ scope: uniqueScope(), key: "a", max: 1, windowMs: 60_000 })).isAllowed).toBe(true);
	});

	it("resets after the window elapses", async () => {
		vi.useFakeTimers();
		const scope = uniqueScope();
		const options = { scope, key: "k", max: 1, windowMs: 1_000 };
		await checkRateLimit(options);
		expect((await checkRateLimit(options)).isAllowed).toBe(false);
		vi.advanceTimersByTime(1_001);
		expect((await checkRateLimit(options)).isAllowed).toBe(true);
	});

	it("clearRateLimit frees the bucket", async () => {
		const scope = uniqueScope();
		const options = { scope, key: "k", max: 1, windowMs: 60_000 };
		await checkRateLimit(options);
		await clearRateLimit(scope, "k", 60_000);
		expect((await checkRateLimit(options)).isAllowed).toBe(true);
	});

	it("allows when no key is provided", async () => {
		const result = await checkRateLimit({ scope: uniqueScope(), key: "", max: 1, windowMs: 1_000 });
		expect(result).toEqual({ isAllowed: true, retryAfterMs: 0, remaining: 1 });
	});
});

describe("checkRateLimit (Redis REST backend)", () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		stubNoRedis();
		vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io/");
		vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
		vi.stubGlobal("fetch", fetchMock);
		fetchMock.mockReset();
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		setRateLimitStore(null);
	});

	it("prefers the generic REDIS_REST_* names over the Upstash aliases", async () => {
		vi.stubEnv("REDIS_REST_URL", "https://redis.example.com");
		vi.stubEnv("REDIS_REST_TOKEN", "generic-token");
		fetchMock.mockResolvedValueOnce(pipelineReply(1));
		await checkRateLimit({ scope: uniqueScope(), key: "ip", max: 5, windowMs: 60_000 });
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("https://redis.example.com/pipeline");
		expect((init.headers as Record<string, string>).Authorization).toBe("Bearer generic-token");
	});

	it("uses Redis ahead of a registered shared store", async () => {
		const store = fakeStore();
		setRateLimitStore(store);
		fetchMock.mockResolvedValueOnce(pipelineReply(1));
		await checkRateLimit({ scope: uniqueScope(), key: "ip", max: 5, windowMs: 60_000 });
		expect(store.increment).not.toHaveBeenCalled();
		expect(activeRateLimitBackend()).toBe("redis-rest");
	});

	function pipelineReply(count: number) {
		return new Response(JSON.stringify([{ result: count }, { result: 1 }]), { status: 200 });
	}

	it("sends INCR + PEXPIRE to /pipeline with bearer auth", async () => {
		fetchMock.mockResolvedValueOnce(pipelineReply(1));
		const scope = uniqueScope();
		const result = await checkRateLimit({ scope, key: "ip", max: 5, windowMs: 60_000 });
		expect(result).toMatchObject({ isAllowed: true, remaining: 4 });

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("https://example.upstash.io/pipeline");
		expect(init.method).toBe("POST");
		expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-token");
		const commands = JSON.parse(String(init.body)) as Array<Array<string | number>>;
		expect(commands[0]?.[0]).toBe("INCR");
		expect(String(commands[0]?.[1])).toMatch(new RegExp(`^rl:${scope}:ip:\\d+$`));
		expect(commands[1]).toEqual(["PEXPIRE", commands[0]?.[1], 60_000]);
	});

	it("denies once the shared counter exceeds max", async () => {
		fetchMock.mockResolvedValueOnce(pipelineReply(6));
		const result = await checkRateLimit({ scope: uniqueScope(), key: "ip", max: 5, windowMs: 60_000 });
		expect(result.isAllowed).toBe(false);
		expect(result.retryAfterMs).toBeGreaterThan(0);
	});

	it("fails open to the in-memory limiter when Upstash errors", async () => {
		fetchMock.mockRejectedValue(new Error("network down"));
		const scope = uniqueScope();
		const options = { scope, key: "ip", max: 1, windowMs: 60_000 };
		expect((await checkRateLimit(options)).isAllowed).toBe(true);
		// Memory fallback still enforces the limit.
		expect((await checkRateLimit(options)).isAllowed).toBe(false);
	});

	it("falls back on non-2xx and command errors", async () => {
		fetchMock.mockResolvedValueOnce(new Response("nope", { status: 500 }));
		expect((await checkRateLimit({ scope: uniqueScope(), key: "ip", max: 1, windowMs: 60_000 })).isAllowed).toBe(true);
		fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{ error: "ERR" }, { result: 1 }]), { status: 200 }));
		expect((await checkRateLimit({ scope: uniqueScope(), key: "ip", max: 1, windowMs: 60_000 })).isAllowed).toBe(true);
	});

	it("clearRateLimit issues a DEL for the current window", async () => {
		fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{ result: 1 }]), { status: 200 }));
		const scope = uniqueScope();
		await clearRateLimit(scope, "ip", 60_000);
		const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		const commands = JSON.parse(String(init.body)) as Array<Array<string>>;
		expect(commands[0]?.[0]).toBe("DEL");
		expect(commands[0]?.[1]).toMatch(new RegExp(`^rl:${scope}:ip:\\d+$`));
	});
});

function fakeStore() {
	const counts = new Map<string, number>();
	return {
		name: "fake",
		increment: vi.fn(async (bucketId: string, _expiresAt: Date) => {
			const next = (counts.get(bucketId) ?? 0) + 1;
			counts.set(bucketId, next);
			return next;
		}),
		clear: vi.fn(async (bucketId: string) => {
			counts.delete(bucketId);
		}),
	} satisfies RateLimitStore;
}

describe("checkRateLimit (registered shared store)", () => {
	beforeEach(() => {
		stubNoRedis();
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
		setRateLimitStore(null);
	});

	it("counts through the store and denies past max", async () => {
		const store = fakeStore();
		setRateLimitStore(store);
		expect(activeRateLimitBackend()).toBe("fake");
		const scope = uniqueScope();
		const options = { scope, key: "ip", max: 2, windowMs: 60_000 };
		expect(await checkRateLimit(options)).toMatchObject({ isAllowed: true, remaining: 1 });
		expect(await checkRateLimit(options)).toMatchObject({ isAllowed: true, remaining: 0 });
		const denied = await checkRateLimit(options);
		expect(denied.isAllowed).toBe(false);
		expect(denied.retryAfterMs).toBeGreaterThan(0);

		const [bucketId, expiresAt] = store.increment.mock.calls[0] as [string, Date];
		expect(bucketId).toMatch(new RegExp(`^rl:${scope}:ip:\\d+$`));
		expect(expiresAt.getTime() % 60_000).toBe(0);
		expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
	});

	it("clearRateLimit deletes the current window in the store", async () => {
		const store = fakeStore();
		setRateLimitStore(store);
		const scope = uniqueScope();
		const options = { scope, key: "ip", max: 1, windowMs: 60_000 };
		await checkRateLimit(options);
		expect((await checkRateLimit(options)).isAllowed).toBe(false);
		await clearRateLimit(scope, "ip", 60_000);
		expect(store.clear).toHaveBeenCalledTimes(1);
		expect((await checkRateLimit(options)).isAllowed).toBe(true);
	});

	it("fails open to memory when the store throws", async () => {
		setRateLimitStore({ ...fakeStore(), increment: vi.fn().mockRejectedValue(new Error("mongo down")) });
		const options = { scope: uniqueScope(), key: "ip", max: 1, windowMs: 60_000 };
		expect((await checkRateLimit(options)).isAllowed).toBe(true);
		expect((await checkRateLimit(options)).isAllowed).toBe(false);
	});

	it("fails open to memory when the store hangs", async () => {
		vi.useFakeTimers();
		setRateLimitStore({ ...fakeStore(), increment: vi.fn(() => new Promise<number>(() => {})) });
		const pending = checkRateLimit({ scope: uniqueScope(), key: "ip", max: 1, windowMs: 60_000 });
		await vi.advanceTimersByTimeAsync(2_000);
		expect((await pending).isAllowed).toBe(true);
	});

	it("fails open when the store returns a non-number", async () => {
		setRateLimitStore({ ...fakeStore(), increment: vi.fn().mockResolvedValue(Number.NaN) });
		expect((await checkRateLimit({ scope: uniqueScope(), key: "ip", max: 1, windowMs: 60_000 })).isAllowed).toBe(true);
	});
});

describe("getClientIp", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("without CLIENT_IP_HEADER walks the default chain", () => {
		vi.stubEnv("CLIENT_IP_HEADER", "");
		expect(getClientIp(new Headers({ "x-vercel-forwarded-for": "1.1.1.1", "x-real-ip": "2.2.2.2", "x-forwarded-for": "3.3.3.3" }))).toBe("1.1.1.1");
		expect(getClientIp(new Headers({ "cf-connecting-ip": "6.6.6.6", "x-real-ip": "2.2.2.2" }))).toBe("6.6.6.6");
		expect(getClientIp(new Headers({ "x-real-ip": "2.2.2.2", "x-forwarded-for": "3.3.3.3, 4.4.4.4" }))).toBe("2.2.2.2");
		expect(getClientIp(new Headers({ "x-forwarded-for": "3.3.3.3, 4.4.4.4" }))).toBe("3.3.3.3");
	});

	it("with CLIENT_IP_HEADER trusts only that header (first value)", () => {
		vi.stubEnv("CLIENT_IP_HEADER", "X-Real-IP");
		expect(getClientIp(new Headers({ "x-vercel-forwarded-for": "1.1.1.1", "x-real-ip": "2.2.2.2, 9.9.9.9" }))).toBe("2.2.2.2");
		expect(getClientIp(new Headers({ "x-forwarded-for": "3.3.3.3" }))).toBe("unknown");
	});

	it("accepts a Request and falls back to 'unknown'", () => {
		vi.stubEnv("CLIENT_IP_HEADER", "");
		expect(getClientIp(new Request("https://x.test/", { headers: { "x-real-ip": "5.5.5.5" } }))).toBe("5.5.5.5");
		expect(getClientIp(new Headers())).toBe("unknown");
	});
});
