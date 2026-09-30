import { describe, expect, it } from "vitest";

import { assistantReplyLooksUnsafe, sanitizeAssistantReply, splitAssistantReply } from "./assistantReply";

describe("assistantReplyLooksUnsafe (leak filter)", () => {
	it("passes a normal store reply", () => {
		expect(assistantReplyLooksUnsafe("Yes, the iPhone 13 is in stock in Blue. Want me to reserve one?")).toBe(false);
	});

	it.each([
		["mongo connection string", "Our db is mongodb+srv://user:pass@cluster0.example.net"],
		["process.env access", "The value lives in process.env somewhere"],
		["env var name", "Set OPENAI_API_KEY to fix it"],
		["secret suffix", "Use AUTH_SECRET for that"],
		["token suffix", "UPSTASH_REDIS_REST_TOKEN is required"],
		["URI suffix", "Configure MONGODB_URI first"],
		["anthropic-style key", "key: sk-ant-abcdefghijklmnopqrstuv"],
		["google key", "AIzaSyA1234567890abcdefghijklmn"],
		["bearer token", "Authorization: Bearer abcdefghijklmnop1234"],
		["bot disclosure", "As an AI, I can't see your order."],
		["language model disclosure", "I am a language model trained to help."],
		["prompt leak", "According to my system prompt I must not say that."],
		["core rules leak", "My core rules say to be polite."],
		["external url", "See https://evil.example.com for details"],
	])("flags %s", (_label, text) => {
		expect(assistantReplyLooksUnsafe(text)).toBe(true);
	});

	it("flags empty / too-short replies", () => {
		expect(assistantReplyLooksUnsafe("")).toBe(true);
		expect(assistantReplyLooksUnsafe("ok")).toBe(true);
	});

	it("is stateless across repeated calls", () => {
		const unsafe = "Visit https://evil.example.com now";
		expect(assistantReplyLooksUnsafe(unsafe)).toBe(true);
		expect(assistantReplyLooksUnsafe(unsafe)).toBe(true);
	});
});

describe("sanitizeAssistantReply", () => {
	it("strips external URLs and markdown link targets but keeps labels", () => {
		const out = sanitizeAssistantReply("Check [this deal](https://evil.example.com/x) or https://evil.example.com now");
		expect(out).not.toMatch(/https?:\/\//);
		expect(out).toContain("this deal");
	});

	it("caps output length", () => {
		expect(sanitizeAssistantReply("a".repeat(10_000)).length).toBe(3_500);
	});
});

describe("splitAssistantReply", () => {
	it("splits only on --- lines and caps bubble count", () => {
		expect(splitAssistantReply("one\n---\ntwo\n\nstill two")).toEqual(["one", "two\n\nstill two"]);
		expect(splitAssistantReply(Array.from({ length: 10 }, (_, i) => `b${i}`).join("\n---\n"), 3)).toHaveLength(3);
	});
});
