import { describe, expect, it } from "vitest";

import { MAX_INPUT_LENGTH } from "./constants";
import { isValidationError, safeParseInt, validateEmail, validatePassword, validateString } from "./validation";

describe("validateString", () => {
	it("trims and returns valid input", () => {
		expect(validateString("  Ali  ", { label: "Name" })).toBe("Ali");
	});

	it("rejects missing, blank and non-string required values", () => {
		expect(validateString(undefined, { label: "Name" })).toEqual({ error: "Name must be a string." });
		expect(validateString("   ", { label: "Name" })).toEqual({ error: "Name is required." });
		expect(validateString(42, { label: "Name" })).toEqual({ error: "Name must be a string." });
	});

	it("enforces inclusive min / max on the trimmed value", () => {
		expect(validateString(" ab ", { label: "City", min: 2 })).toBe("ab");
		expect(validateString("a", { label: "City", min: 2 })).toEqual({ error: "City must be at least 2 characters." });
		expect(validateString("abcde", { label: "Code", max: 5 })).toBe("abcde");
		expect(validateString("abcdef", { label: "Code", max: 5 })).toEqual({ error: "Code must be at most 5 characters." });
	});

	it("defaults max to MAX_INPUT_LENGTH", () => {
		expect(isValidationError(validateString("x".repeat(MAX_INPUT_LENGTH), { label: "X" }))).toBe(false);
		expect(isValidationError(validateString("x".repeat(MAX_INPUT_LENGTH + 1), { label: "X" }))).toBe(true);
	});

	it("allows empty / missing optional values", () => {
		expect(validateString(undefined, { label: "Area", required: false })).toBe("");
		expect(validateString(null, { label: "Area", required: false })).toBe("");
		expect(validateString("  ", { label: "Area", required: false })).toBe("");
	});
});

describe("validateEmail", () => {
	it("lowercases valid emails", () => {
		expect(validateEmail("  Owner@Store.PK ")).toBe("owner@store.pk");
	});

	it("rejects malformed and over-long emails", () => {
		expect(validateEmail("no-at-sign")).toEqual({ error: "Email must be a valid email address." });
		expect(validateEmail("a@b")).toEqual({ error: "Email must be a valid email address." });
		expect(isValidationError(validateEmail(`${"a".repeat(315)}@x.com`))).toBe(true);
	});
});

describe("validatePassword", () => {
	it("requires 8–128 chars with a letter and a digit", () => {
		expect(validatePassword("abcdefg1")).toBe("abcdefg1");
		expect(validatePassword("abc1")).toEqual({ error: "Password must be at least 8 characters." });
		expect(validatePassword("abcdefgh")).toEqual({ error: "Password must contain a letter and a number." });
		expect(validatePassword("12345678")).toEqual({ error: "Password must contain a letter and a number." });
		expect(isValidationError(validatePassword(`a1${"x".repeat(127)}`))).toBe(true);
		expect(validatePassword(undefined)).toEqual({ error: "Password is required." });
	});
});

describe("safeParseInt", () => {
	it("parses non-negative integers and falls back otherwise", () => {
		expect(safeParseInt("12", 1)).toBe(12);
		expect(safeParseInt("0", 1)).toBe(0);
		expect(safeParseInt("-3", 1)).toBe(1);
		expect(safeParseInt("abc", 1)).toBe(1);
		expect(safeParseInt(null, 7)).toBe(7);
		expect(safeParseInt("5.9", 1)).toBe(5);
	});
});

describe("isValidationError", () => {
	it("recognizes only error objects", () => {
		expect(isValidationError({ error: "x" })).toBe(true);
		expect(isValidationError("ok")).toBe(false);
		expect(isValidationError(null)).toBe(false);
	});
});
