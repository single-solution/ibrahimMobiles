import { describe, expect, it } from "vitest";

import { guestChatLoginRequired } from "./guestLimits";

describe("guestChatLoginRequired", () => {
	const guest = { phoneNumber: "anon:1234", guestMessageLimit: 2 };

	it("uses a precomputed customer message count when given", () => {
		expect(guestChatLoginRequired({ ...guest, customerMessageCount: 2 })).toBe(true);
		expect(guestChatLoginRequired({ ...guest, customerMessageCount: 1 })).toBe(false);
	});

	it("falls back to counting in-memory messages", () => {
		expect(guestChatLoginRequired({ ...guest, messages: [{ author: "customer" }, { author: "assistant" }, { author: "customer" }] })).toBe(true);
		expect(guestChatLoginRequired({ ...guest, messages: [] })).toBe(false);
	});

	it("never gates signed-in or non-anonymous threads", () => {
		expect(guestChatLoginRequired({ ...guest, customerId: "abc", customerMessageCount: 99 })).toBe(false);
		expect(guestChatLoginRequired({ phoneNumber: "+923001234567", guestMessageLimit: 2, customerMessageCount: 99 })).toBe(false);
	});
});
