import { describe, expect, it } from "vitest";

import { maskEmail, maskPhone } from "./mask";

describe("maskPhone", () => {
	it("keeps only the last four digits", () => {
		expect(maskPhone("+92 320 4862403")).toBe("***2403");
		expect(maskPhone("03204862403")).toBe("***2403");
	});

	it("fully masks short / empty input", () => {
		expect(maskPhone("12")).toBe("***");
		expect(maskPhone("")).toBe("***");
		expect(maskPhone(null)).toBe("***");
		expect(maskPhone(undefined)).toBe("***");
	});
});

describe("maskEmail", () => {
	it("keeps the first character and the domain", () => {
		expect(maskEmail("ibrahim@example.com")).toBe("i***@example.com");
		expect(maskEmail("  a@b.co ")).toBe("a***@b.co");
	});

	it("fully masks values that are not emails", () => {
		expect(maskEmail("not-an-email")).toBe("***");
		expect(maskEmail("@example.com")).toBe("***");
		expect(maskEmail("user@")).toBe("***");
		expect(maskEmail(null)).toBe("***");
	});
});
