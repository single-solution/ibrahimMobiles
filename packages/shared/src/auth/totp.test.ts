import { describe, expect, it } from "vitest";

import {
	base32Decode,
	base32Encode,
	buildOtpAuthUri,
	generateRecoveryCodes,
	generateTotpSecret,
	hashRecoveryCode,
	hotp,
	looksLikeRecoveryCode,
	totpCode,
	verifyTotp,
} from "./totp";

/** RFC 6238 Appendix B test secret (ASCII "12345678901234567890"). */
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("TOTP (RFC 6238)", () => {
	it("matches the RFC 6238 SHA-1 test vectors (last 6 digits)", () => {
		const vectors: Array<[number, string]> = [
			[59, "94287082"],
			[1111111109, "07081804"],
			[1111111111, "14050471"],
			[1234567890, "89005924"],
			[2000000000, "69279037"],
			[20000000000, "65353130"],
		];
		for (const [seconds, expected] of vectors) {
			expect(totpCode(RFC_SECRET, seconds * 1000)).toBe(expected.slice(-6));
		}
	});

	it("matches the RFC 4226 HOTP vectors", () => {
		const secret = Buffer.from("12345678901234567890", "ascii");
		expect([0, 1, 2, 9].map((counter) => hotp(secret, counter))).toEqual(["755224", "287082", "359152", "520489"]);
	});

	it("round-trips base32", () => {
		const bytes = Buffer.from([0, 1, 2, 250, 255, 128, 7]);
		expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
		expect(base32Decode("mzxw 6ytb oi======")).toEqual(Buffer.from("foobar"));
		expect(() => base32Decode("not-base32!")).toThrow();
	});

	it("accepts ±1 step, rejects older codes and replays", () => {
		const secret = generateTotpSecret();
		const now = 1_700_000_000_000;
		const current = totpCode(secret, now);
		const step = verifyTotp(secret, current, { nowMs: now });
		expect(step).toBe(Math.floor(now / 30_000));
		expect(verifyTotp(secret, totpCode(secret, now - 30_000), { nowMs: now })).toBe(step! - 1);
		expect(verifyTotp(secret, totpCode(secret, now + 30_000), { nowMs: now })).toBe(step! + 1);
		expect(verifyTotp(secret, totpCode(secret, now - 90_000), { nowMs: now })).toBeNull();
		expect(verifyTotp(secret, current, { nowMs: now, lastUsedStep: step })).toBeNull();
		expect(verifyTotp(secret, `${current.slice(0, 3)} ${current.slice(3)}`, { nowMs: now })).toBe(step);
		expect(verifyTotp(secret, "abcdef", { nowMs: now })).toBeNull();
		expect(verifyTotp("!!!", current, { nowMs: now })).toBeNull();
	});

	it("builds an otpauth URI", () => {
		const uri = buildOtpAuthUri({ issuer: "My Store", accountName: "owner@example.com", secret: "ABC" });
		expect(uri.startsWith("otpauth://totp/My%20Store:owner%40example.com?")).toBe(true);
		expect(new URL(uri).searchParams.get("secret")).toBe("ABC");
		expect(new URL(uri).searchParams.get("issuer")).toBe("My Store");
	});
});

describe("recovery codes", () => {
	it("generates 8 unique, recognisable codes with stable hashes", () => {
		const codes = generateRecoveryCodes();
		expect(codes).toHaveLength(8);
		expect(new Set(codes).size).toBe(8);
		for (const code of codes) {
			expect(code).toMatch(/^[2-9A-HJKMNP-Z]{5}-[2-9A-HJKMNP-Z]{5}$/);
			expect(looksLikeRecoveryCode(code)).toBe(true);
			expect(hashRecoveryCode(code.toLowerCase().replace("-", " "))).toBe(hashRecoveryCode(code));
		}
		expect(looksLikeRecoveryCode("123456")).toBe(false);
	});
});
