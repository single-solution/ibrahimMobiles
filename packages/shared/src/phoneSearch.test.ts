import { describe, expect, it } from "vitest";

import { buildPhoneSearchClauses, collectPhoneDigits, parsePhoneSearch, phoneDigitsForUpdate, phoneDigitsFromOrderUpdate } from "./phoneSearch";

describe("parsePhoneSearch", () => {
	it("matches the last 10 digits for any full-number shape", () => {
		for (const query of ["0320-4862403", "+92 320 4862403", "923204862403", "3204862403", "(0320) 486 2403"]) {
			expect(parsePhoneSearch(query)).toEqual({ fingerprint: "3204862403", partialDigits: null });
		}
	});

	it("treats short digit runs as partial and letters as text", () => {
		expect(parsePhoneSearch("2403")).toEqual({ fingerprint: null, partialDigits: "2403" });
		expect(parsePhoneSearch("486-24")).toEqual({ fingerprint: null, partialDigits: "48624" });
		expect(parsePhoneSearch("123")).toEqual({ fingerprint: null, partialDigits: null });
		expect(parsePhoneSearch("IM-2026-0001")).toEqual({ fingerprint: null, partialDigits: null });
		expect(parsePhoneSearch("Ali")).toEqual({ fingerprint: null, partialDigits: null });
		expect(parsePhoneSearch("")).toEqual({ fingerprint: null, partialDigits: null });
	});
});

describe("buildPhoneSearchClauses", () => {
	it("uses equality for a full number (plus E.164 when asked)", () => {
		expect(buildPhoneSearchClauses(parsePhoneSearch("0320 4862403"), { digitsField: "phoneDigits" })).toEqual([{ phoneDigits: "3204862403" }]);
		expect(buildPhoneSearchClauses(parsePhoneSearch("0320 4862403"), { digitsField: "phoneDigits", e164Field: "phoneNumber" })).toEqual([
			{ phoneDigits: "3204862403" },
			{ phoneNumber: "+923204862403" },
		]);
	});

	it("uses an escaped substring for partial digits and nothing for text", () => {
		expect(buildPhoneSearchClauses(parsePhoneSearch("2403"), { digitsField: "phoneDigits" })).toEqual([{ phoneDigits: { $regex: "2403" } }]);
		expect(buildPhoneSearchClauses(parsePhoneSearch("Ali"), { digitsField: "phoneDigits" })).toEqual([]);
	});
});

describe("collectPhoneDigits / phoneDigitsForUpdate", () => {
	it("dedupes normalized digits", () => {
		expect(collectPhoneDigits(["0320-4862403", "+923204862403", "0301 1234567", undefined, "12"])).toEqual(["3204862403", "3011234567"]);
	});

	it("reads phoneNumber from direct, $set and $setOnInsert updates", () => {
		expect(phoneDigitsForUpdate({ phoneNumber: "03204862403" })).toEqual({ operator: "$set", digits: "3204862403" });
		expect(phoneDigitsForUpdate({ $set: { phoneNumber: "+923204862403" } })).toEqual({ operator: "$set", digits: "3204862403" });
		expect(phoneDigitsForUpdate({ $setOnInsert: { phoneNumber: "3204862403" } })).toEqual({ operator: "$setOnInsert", digits: "3204862403" });
		expect(phoneDigitsForUpdate({ $set: { name: "x" } })).toBeUndefined();
		expect(phoneDigitsForUpdate(null)).toBeUndefined();
	});
});

describe("phoneDigitsFromOrderUpdate", () => {
	it("detects snapshot/address phone writes", () => {
		expect(phoneDigitsFromOrderUpdate({ $set: { "customerSnapshot.phoneNumber": "0320 4862403" } })).toEqual({ touched: true, digits: ["3204862403"] });
		expect(phoneDigitsFromOrderUpdate({ $set: { address: { phoneNumber: "03011234567", city: "Lahore" } } })).toEqual({ touched: true, digits: ["3011234567"] });
		expect(phoneDigitsFromOrderUpdate({ $set: { "customerSnapshot.phoneNumber": "", "address.phoneNumber": "" } })).toEqual({ touched: true, digits: [] });
		expect(phoneDigitsFromOrderUpdate({ $set: { status: "confirmed" } })).toEqual({ touched: false, digits: [] });
	});
});
