import { describe, expect, it } from "vitest";

import {
	CLIENT_ERROR_MAX_MESSAGE_LENGTH,
	CLIENT_ERROR_MAX_STACK_LENGTH,
	createClientErrorSampler,
	describeThrown,
	sanitizeClientErrorReport,
	stripQuery,
	truncate,
} from "./clientErrors";

describe("stripQuery", () => {
	it("drops query string and hash from paths", () => {
		expect(stripQuery("/checkout?phone=0300&x=1#top")).toBe("/checkout");
		expect(stripQuery("/account#orders")).toBe("/account");
		expect(stripQuery("/plain")).toBe("/plain");
	});

	it("reduces absolute URLs to the pathname (origin optional)", () => {
		expect(stripQuery("https://shop.example/p/a?token=secret")).toBe("/p/a");
		expect(stripQuery("https://cdn.example/_next/app.js?v=1", { keepOrigin: true })).toBe("https://cdn.example/_next/app.js");
	});
});

describe("truncate", () => {
	it("caps long strings and leaves short ones", () => {
		expect(truncate("abcdef", 3)).toBe("abc");
		expect(truncate("ab", 3)).toBe("ab");
	});
});

describe("sanitizeClientErrorReport", () => {
	it("rejects non-objects and missing messages", () => {
		expect(sanitizeClientErrorReport(null)).toBeNull();
		expect(sanitizeClientErrorReport("boom")).toBeNull();
		expect(sanitizeClientErrorReport([])).toBeNull();
		expect(sanitizeClientErrorReport({ message: "   " })).toBeNull();
		expect(sanitizeClientErrorReport({ message: 42 })).toBeNull();
	});

	it("truncates message and stack and strips PII-bearing query strings", () => {
		const report = sanitizeClientErrorReport({
			kind: "error",
			message: "m".repeat(CLIENT_ERROR_MAX_MESSAGE_LENGTH + 100),
			stack: "s".repeat(CLIENT_ERROR_MAX_STACK_LENGTH + 100),
			path: "/orders/track?phone=03001234567",
			source: "https://shop.example/_next/chunk.js?x=1",
			line: 12,
			column: 4,
			digest: "123abc",
		});
		expect(report).not.toBeNull();
		expect(report?.message).toHaveLength(CLIENT_ERROR_MAX_MESSAGE_LENGTH);
		expect(report?.stack).toHaveLength(CLIENT_ERROR_MAX_STACK_LENGTH);
		expect(report?.path).toBe("/orders/track");
		expect(report?.source).toBe("https://shop.example/_next/chunk.js");
		expect(report?.line).toBe(12);
		expect(report?.column).toBe(4);
		expect(report?.digest).toBe("123abc");
	});

	it("defaults unknown kind/path and drops invalid or extra fields", () => {
		const report = sanitizeClientErrorReport({ kind: "evil", message: "x", line: -1, column: 1.5, path: 7, extra: "drop me" });
		expect(report).toEqual({ kind: "error", message: "x", path: "/" });
	});
});

describe("describeThrown", () => {
	it("handles errors, strings and arbitrary values", () => {
		const error = new Error("bad");
		expect(describeThrown(error)).toEqual({ message: "bad", stack: error.stack });
		expect(describeThrown("oops")).toEqual({ message: "oops" });
		expect(describeThrown({ code: 1 })).toEqual({ message: '{"code":1}' });
		expect(describeThrown(undefined)).toEqual({ message: "undefined" });
		const circular: Record<string, unknown> = {};
		circular.self = circular;
		expect(describeThrown(circular).message).toBe("[object Object]");
	});
});

describe("createClientErrorSampler", () => {
	it("dedupes identical reports", () => {
		const sampler = createClientErrorSampler(5);
		expect(sampler.shouldReport({ kind: "error", message: "a" })).toBe(true);
		expect(sampler.shouldReport({ kind: "error", message: "a" })).toBe(false);
		expect(sampler.shouldReport({ kind: "unhandledrejection", message: "a" })).toBe(true);
		expect(sampler.shouldReport({ kind: "boundary", message: "a", digest: "d1" })).toBe(true);
		expect(sampler.shouldReport({ kind: "boundary", message: "a", digest: "d2" })).toBe(true);
	});

	it("stops after the per-page budget", () => {
		const sampler = createClientErrorSampler(2);
		expect(sampler.shouldReport({ kind: "error", message: "1" })).toBe(true);
		expect(sampler.shouldReport({ kind: "error", message: "2" })).toBe(true);
		expect(sampler.shouldReport({ kind: "error", message: "3" })).toBe(false);
	});
});
