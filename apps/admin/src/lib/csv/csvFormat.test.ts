import { describe, expect, it } from "vitest";

import { csvAttributes, csvStoreDateTime, csvWholeNumber } from "./csvFormat";

describe("csv formatters", () => {
	it("writes store-zone wall-clock time (default Asia/Karachi)", () => {
		expect(csvStoreDateTime("2026-09-29T19:30:00.000Z")).toBe("2026-09-30 00:30");
		expect(csvStoreDateTime(undefined)).toBe("");
		expect(csvStoreDateTime("nope")).toBe("");
	});

	it("keeps numbers numeric", () => {
		expect(csvWholeNumber(12500.4)).toBe(12500);
		expect(csvWholeNumber(undefined)).toBe("");
	});

	it("summarises attributes deterministically", () => {
		expect(csvAttributes({ storage: "128gb", color: ["blue", "black"] }, { storage: "128 GB" })).toBe("color=blue|black; storage=128 GB");
		expect(csvAttributes(undefined)).toBe("");
	});
});
