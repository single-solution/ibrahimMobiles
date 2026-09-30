import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkRateLimit, clearRateLimit, getClientIp } from "./rateLimit";

let scopeCounter = 0;
function uniqueScope(): string {
	scopeCounter += 1;
	return `test-scope-${scopeCounter}`;
}

describe("checkRateLimit (in-memory backend)", () => {
	beforeEach(() => {
		vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
		vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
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

describe("checkRateLimit (Upstash backend)", () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io/");
		vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
		vi.stubGlobal("fetch", fetchMock);
		fetchMock.mockReset();
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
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

describe("getClientIp", () => {
	it("prefers x-vercel-forwarded-for, then x-real-ip, then x-forwarded-for", () => {
		expect(getClientIp(new Headers({ "x-vercel-forwarded-for": "1.1.1.1", "x-real-ip": "2.2.2.2", "x-forwarded-for": "3.3.3.3" }))).toBe("1.1.1.1");
		expect(getClientIp(new Headers({ "x-real-ip": "2.2.2.2", "x-forwarded-for": "3.3.3.3, 4.4.4.4" }))).toBe("2.2.2.2");
		expect(getClientIp(new Headers({ "x-forwarded-for": "3.3.3.3, 4.4.4.4" }))).toBe("3.3.3.3");
	});

	it("accepts a Request and falls back to 'unknown'", () => {
		expect(getClientIp(new Request("https://x.test/", { headers: { "x-real-ip": "5.5.5.5" } }))).toBe("5.5.5.5");
		expect(getClientIp(new Headers())).toBe("unknown");
	});
});
