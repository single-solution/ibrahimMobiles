import { beforeEach, describe, expect, it, vi } from "vitest";

import { hashOtpCode, verifyOtpCode } from "./otpHash";

describe("otpHash", () => {
	beforeEach(() => {
		vi.stubEnv("AUTH_SECRET", "test-secret-with-enough-entropy-000000");
	});

	it("produces a deterministic 64-char hex HMAC", async () => {
		const first = await hashOtpCode("123456");
		expect(first).toMatch(/^[0-9a-f]{64}$/);
		expect(await hashOtpCode("123456")).toBe(first);
		expect(await hashOtpCode("654321")).not.toBe(first);
	});

	it("verifies the right code and rejects others", async () => {
		const stored = await hashOtpCode("123456");
		expect(await verifyOtpCode("123456", stored)).toBe(true);
		expect(await verifyOtpCode("123457", stored)).toBe(false);
		expect(await verifyOtpCode("123456", stored.slice(0, 10))).toBe(false);
	});

	it("depends on AUTH_SECRET", async () => {
		const stored = await hashOtpCode("123456");
		vi.stubEnv("AUTH_SECRET", "a-different-secret-with-entropy-111111");
		expect(await verifyOtpCode("123456", stored)).toBe(false);
	});

	it("throws without AUTH_SECRET", async () => {
		vi.stubEnv("AUTH_SECRET", "");
		await expect(hashOtpCode("123456")).rejects.toThrow(/AUTH_SECRET/);
	});
});
