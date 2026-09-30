import { describe, expect, it } from "vitest";

import {
	asArray,
	asNumber,
	asString,
	coerceDate,
	normalizeChatAttachment,
	normalizeChatMessageAuthor,
	normalizeChatStatus,
	objectIdString,
	toIsoDate,
	toMillis,
} from "./wireCoercion";

describe("date coercion", () => {
	it("accepts Dates and parseable strings", () => {
		const date = new Date("2026-01-02T00:00:00.000Z");
		expect(coerceDate(date)).toBe(date);
		expect(coerceDate("2026-01-02T00:00:00.000Z")?.getTime()).toBe(date.getTime());
	});

	it("returns null for empty or invalid values", () => {
		expect(coerceDate(null)).toBeNull();
		expect(coerceDate("")).toBeNull();
		expect(coerceDate("not a date")).toBeNull();
	});

	it("falls back for invalid values", () => {
		expect(toIsoDate("nope")).toBe(new Date(0).toISOString());
		expect(toMillis("nope", 42)).toBe(42);
		expect(toMillis("2026-01-02T00:00:00.000Z")).toBe(Date.UTC(2026, 0, 2));
	});
});

describe("primitive coercion", () => {
	it("asArray / asString / asNumber", () => {
		expect(asArray([1, 2])).toEqual([1, 2]);
		expect(asArray({ length: 1 })).toEqual([]);
		expect(asString(5, "d")).toBe("d");
		expect(asString("s")).toBe("s");
		expect(asNumber(Number.NaN, 7)).toBe(7);
		expect(asNumber(Number.POSITIVE_INFINITY)).toBe(0);
		expect(asNumber(3)).toBe(3);
		expect(asNumber("3")).toBe(0);
	});

	it("objectIdString stringifies objects only", () => {
		expect(objectIdString({ toString: () => "abc" })).toBe("abc");
		expect(objectIdString("abc")).toBe("");
		expect(objectIdString(null)).toBe("");
	});
});

describe("chat normalisers", () => {
	it("maps legacy statuses and unknown values to open", () => {
		expect(normalizeChatStatus("pending")).toBe("open");
		expect(normalizeChatStatus("new")).toBe("open");
		expect(normalizeChatStatus(123)).toBe("open");
	});

	it("defaults unknown authors to customer", () => {
		expect(normalizeChatMessageAuthor("hacker")).toBe("customer");
		expect(normalizeChatMessageAuthor(undefined)).toBe("customer");
	});

	it("normalises file attachments and rejects incomplete ones", () => {
		expect(normalizeChatAttachment({ kind: "file", url: "https://x/a.pdf", mime: "application/pdf", filename: "a.pdf", sizeBytes: 10 })).toEqual({
			kind: "file",
			url: "https://x/a.pdf",
			mime: "application/pdf",
			filename: "a.pdf",
			sizeBytes: 10,
		});
		expect(normalizeChatAttachment({ kind: "file", url: "https://x/a.pdf" })).toBeNull();
		expect(normalizeChatAttachment({ kind: "script" })).toBeNull();
		expect(normalizeChatAttachment(null)).toBeNull();
		expect(normalizeChatAttachment("x")).toBeNull();
	});
});
