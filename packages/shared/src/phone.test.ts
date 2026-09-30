import { describe, expect, it } from "vitest";

import { isPakistanMobileNumber, normalizePhoneNumber, phoneFingerprint } from "./phone";

describe("isPakistanMobileNumber", () => {
	it.each(["03204862403", "0320-4862403", "+92 320 4862403", "923204862403", "3204862403", "0300 1234567", "0345-1234567", "0355-1234567"])("accepts %s", (input) => {
		expect(isPakistanMobileNumber(input)).toBe(true);
	});

	it.each([
		["landline", "042-35761234"],
		["non-mobile operator digit", "03904862403"],
		["too short", "0320486240"],
		["too long", "032048624031"],
		["long junk whose tail looks mobile", "123453204862403"],
		["foreign number", "+1 415 555 0123"],
		["empty", ""],
		["letters", "phone"],
	])("rejects %s", (_label, input) => {
		expect(isPakistanMobileNumber(input)).toBe(false);
	});
});

describe("phone normalisation", () => {
	it("fingerprints and normalises every common shape to the same value", () => {
		for (const input of ["+92 320 4862403", "0320-4862403", "923204862403"]) {
			expect(phoneFingerprint(input)).toBe("3204862403");
			expect(normalizePhoneNumber(input)).toBe("+923204862403");
		}
		expect(phoneFingerprint("123")).toBeNull();
	});
});
