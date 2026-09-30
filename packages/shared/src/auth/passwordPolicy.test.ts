import { describe, expect, it } from "vitest";

import { effectiveFailureCount, loginLockoutDurationMs, loginLockoutRemainingMs } from "./loginLockout";
import { isCommonPassword, validateNewPassword } from "./passwordPolicy";

describe("validateNewPassword", () => {
	it("requires 12–128 characters", () => {
		expect(validateNewPassword("short-pass1")).toEqual({ error: "Password must be at least 12 characters." });
		expect(validateNewPassword(undefined)).toEqual({ error: "Password is required." });
		expect(validateNewPassword("x".repeat(129))).toEqual({ error: "Password must be at most 128 characters." });
		expect(validateNewPassword("velvet orbit canyon 42")).toBe("velvet orbit canyon 42");
	});

	it.each([
		"password1234",
		"Password123!",
		"P@ssw0rd2026",
		"qwertyuiop12",
		"Qwerty123456!",
		"iloveyou2024",
		"pakistan1234",
		"123456789012",
		"aaaaaaaaaaaa",
		"abcdefghijkl",
		"passwordpassword",
		"Welcome@1234",
		"administrator1",
		"1q2w3e4r5t6y",
	])("rejects common password %s", (password) => {
		expect(isCommonPassword(password)).toBe(true);
		expect(validateNewPassword(password)).toHaveProperty("error");
	});

	it.each(["velvet orbit canyon 42", "Xk9#mP2$vL8q", "As!8392014756", "tram-lamp-bicycle-nine", "Zq7!83920147"])("accepts strong password %s", (password) => {
		expect(isCommonPassword(password)).toBe(false);
	});

	it("rejects passwords built from the user's own email / name", () => {
		expect(isCommonPassword("ahmedkhan2026!", { userInputs: ["ahmedkhan@example.com"] })).toBe(true);
		expect(isCommonPassword("zainab-store-99", { userInputs: ["Someone Else"] })).toBe(false);
	});
});

describe("login lockout", () => {
	it("is progressive and capped", () => {
		expect([1, 2, 3, 4].map(loginLockoutDurationMs)).toEqual([0, 0, 0, 0]);
		expect(loginLockoutDurationMs(5)).toBe(60_000);
		expect(loginLockoutDurationMs(6)).toBe(120_000);
		expect(loginLockoutDurationMs(7)).toBe(240_000);
		expect(loginLockoutDurationMs(50)).toBe(3_600_000);
	});

	it("reports remaining time and resets after a quiet day", () => {
		const now = Date.now();
		expect(loginLockoutRemainingMs({ failures: 5, lockedUntil: new Date(now + 5_000) }, now)).toBe(5_000);
		expect(loginLockoutRemainingMs({ failures: 5, lockedUntil: new Date(now - 1) }, now)).toBe(0);
		expect(effectiveFailureCount({ failures: 7, lastFailureAt: new Date(now - 1_000) }, now)).toBe(7);
		expect(effectiveFailureCount({ failures: 7, lastFailureAt: new Date(now - 25 * 3_600_000) }, now)).toBe(0);
		expect(effectiveFailureCount(null, now)).toBe(0);
	});
});
