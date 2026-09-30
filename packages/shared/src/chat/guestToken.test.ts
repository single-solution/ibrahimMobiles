import { SignJWT } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { appendInquiryToGuestToken, signGuestToken, verifyGuestToken } from "./guestToken";

const SECRET = "test-secret-with-enough-entropy-000000";

describe("guest chat tokens", () => {
	beforeEach(() => {
		vi.stubEnv("AUTH_SECRET", SECRET);
	});

	it("round-trips a signed payload", async () => {
		const { token, maxAgeSeconds } = await signGuestToken({ inquiryIds: ["a", "b"], phoneNumber: "+923001234567" }, { days: 7 });
		expect(maxAgeSeconds).toBe(7 * 24 * 60 * 60);
		expect(await verifyGuestToken(token)).toEqual({ inquiryIds: ["a", "b"], phoneNumber: "+923001234567" });
	});

	it("requires at least one inquiry id", async () => {
		await expect(signGuestToken({ inquiryIds: [], phoneNumber: "" }, { days: 1 })).rejects.toThrow();
	});

	it("rejects tampered, foreign-key, empty and wrong-audience tokens", async () => {
		const { token } = await signGuestToken({ inquiryIds: ["a"], phoneNumber: "p" }, { days: 1 });
		expect(await verifyGuestToken(`${token}x`)).toBeNull();
		expect(await verifyGuestToken("")).toBeNull();
		expect(await verifyGuestToken(null)).toBeNull();

		vi.stubEnv("AUTH_SECRET", "a-different-secret-with-entropy-111111");
		expect(await verifyGuestToken(token)).toBeNull();

		vi.stubEnv("AUTH_SECRET", SECRET);
		const wrongAudience = await new SignJWT({ inquiryIds: ["a"], phoneNumber: "p" })
			.setProtectedHeader({ alg: "HS256" })
			.setIssuer("ibrahimmobiles:chat")
			.setAudience("someone-else")
			.setExpirationTime("1d")
			.sign(new TextEncoder().encode(SECRET));
		expect(await verifyGuestToken(wrongAudience)).toBeNull();
	});

	it("appends inquiries without duplicates", async () => {
		const { token } = await signGuestToken({ inquiryIds: ["a"], phoneNumber: "p" }, { days: 1 });
		const next = await appendInquiryToGuestToken(token, "b", "p", { days: 1 });
		expect((await verifyGuestToken(next.token))?.inquiryIds).toEqual(["a", "b"]);
		const again = await appendInquiryToGuestToken(next.token, "a", "p", { days: 1 });
		expect((await verifyGuestToken(again.token))?.inquiryIds).toEqual(["a", "b"]);
		const fresh = await appendInquiryToGuestToken("garbage", "c", "p", { days: 1 });
		expect((await verifyGuestToken(fresh.token))?.inquiryIds).toEqual(["c"]);
	});
});
