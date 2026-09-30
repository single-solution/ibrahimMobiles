import { describe, expect, it } from "vitest";

import { isLuhnValid, looksLikeImei, missingSerialCount, resolveCategoryRequiresSerial, validateLineSerials, validateSerial } from "./serials";

// 490154203237518 is the canonical valid example IMEI.
const VALID_IMEI = "490154203237518";

describe("IMEI", () => {
	it("checks Luhn", () => {
		expect(isLuhnValid(VALID_IMEI)).toBe(true);
		expect(isLuhnValid("490154203237519")).toBe(false);
		expect(isLuhnValid("abc")).toBe(false);
	});

	it("detects IMEI-shaped values", () => {
		expect(looksLikeImei("49-015420-323751-8")).toBe(true);
		expect(looksLikeImei("SN12345")).toBe(false);
		expect(looksLikeImei("12345678901234")).toBe(false);
	});
});

describe("validateSerial", () => {
	it("normalises valid IMEIs to digits", () => {
		expect(validateSerial(" 49 015420 323751 8 ")).toEqual({ ok: true, value: VALID_IMEI, isImei: true });
	});
	it("rejects IMEIs with a bad check digit", () => {
		expect(validateSerial("490154203237519").ok).toBe(false);
	});
	it("accepts free-form serials", () => {
		expect(validateSerial("SN-AB12/34")).toEqual({ ok: true, value: "SN-AB12/34", isImei: false });
	});
	it("rejects blanks, junk characters and long values", () => {
		expect(validateSerial("  ").ok).toBe(false);
		expect(validateSerial("<script>").ok).toBe(false);
		expect(validateSerial("x".repeat(65)).ok).toBe(false);
	});
});

describe("validateLineSerials", () => {
	it("drops blanks and enforces one per unit without duplicates", () => {
		expect(validateLineSerials([VALID_IMEI, "", "SN1"], 2)).toEqual({ ok: true, serials: [VALID_IMEI, "SN1"] });
		expect(validateLineSerials(["SN1", "SN2"], 1).ok).toBe(false);
		expect(validateLineSerials(["SN1", "SN1"], 2).ok).toBe(false);
	});

	it("counts missing units", () => {
		expect(missingSerialCount({ quantity: 3, serials: ["a", " "] })).toBe(2);
		expect(missingSerialCount({ quantity: 1 })).toBe(1);
	});
});

describe("resolveCategoryRequiresSerial", () => {
	it("defaults phone-like categories to required", () => {
		expect(resolveCategoryRequiresSerial({ slug: "phones", label: "Phones" })).toBe(true);
		expect(resolveCategoryRequiresSerial({ slug: "used-mobiles", label: "Used" })).toBe(true);
		expect(resolveCategoryRequiresSerial({ slug: "chargers", label: "Chargers" })).toBe(false);
	});
	it("honours an explicit admin choice", () => {
		expect(resolveCategoryRequiresSerial({ slug: "phones", requiresSerial: false })).toBe(false);
		expect(resolveCategoryRequiresSerial({ slug: "watches", requiresSerial: true })).toBe(true);
	});
});
