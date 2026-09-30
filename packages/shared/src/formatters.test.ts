import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { capitalizeEachWord, formatPrice, formatRelativeDate, formatStorefrontDate, formatStorefrontDateTime, formatTimeAgo, STORE_TIME_ZONE } from "./formatters";

describe("formatPrice", () => {
	it("adds separators and rounds to whole rupees", () => {
		expect(formatPrice(12_500)).toBe("Rs 12,500");
		expect(formatPrice(999.5)).toBe("Rs 1,000");
		expect(formatPrice(0)).toBe("Rs 0");
	});
});

describe("capitalizeEachWord", () => {
	it("uppercases word starts only", () => {
		expect(capitalizeEachWord("apple iPhone s24")).toBe("Apple IPhone S24");
	});
});

describe("storefront dates in the store zone (default Asia/Karachi)", () => {
	it("defaults the store zone when NEXT_PUBLIC_STORE_TIME_ZONE is unset", () => {
		expect(STORE_TIME_ZONE).toBe("Asia/Karachi");
	});

	it("shows the Karachi calendar date even when UTC is still on the previous day", () => {
		// 2026-12-31 20:30 UTC = 2027-01-01 01:30 PKT (the test runner is pinned to UTC).
		const formatted = formatStorefrontDate("2026-12-31T20:30:00Z");
		expect(formatted).toMatch(/\b1\b/);
		expect(formatted).toMatch(/Jan/);
		expect(formatted).toMatch(/2027/);
	});

	it("shows Karachi wall-clock time", () => {
		// 04:15 UTC = 09:15 PKT.
		const formatted = formatStorefrontDateTime("2026-03-12T04:15:00Z");
		expect(formatted).toMatch(/12/);
		expect(formatted).toMatch(/Mar/);
		expect(formatted).toMatch(/9:15/);
		expect(formatted.toLowerCase()).toMatch(/am/);
	});
});

describe("relative formatters", () => {
	const now = new Date("2026-09-30T12:00:00Z");
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(now);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("formatRelativeDate counts days to an end date", () => {
		expect(formatRelativeDate("2026-10-03T12:00:00Z")).toBe("Ends in 3 days");
		expect(formatRelativeDate("2026-10-01T12:00:00Z")).toBe("Ends tomorrow");
		expect(formatRelativeDate("2026-09-30T13:00:00Z")).toBe("Ends today");
		expect(formatRelativeDate("2026-09-28T12:00:00Z")).toBe("Expired");
	});

	it("formatTimeAgo buckets by minute / hour / day / week / month / year", () => {
		const ref = now.toISOString();
		expect(formatTimeAgo("2026-09-30T11:59:40Z", ref)).toBe("just now");
		expect(formatTimeAgo("2026-09-30T11:55:00Z", ref)).toBe("5m ago");
		expect(formatTimeAgo("2026-09-30T09:00:00Z", ref)).toBe("3h ago");
		expect(formatTimeAgo("2026-09-27T12:00:00Z", ref)).toBe("3d ago");
		expect(formatTimeAgo("2026-09-16T12:00:00Z", ref)).toBe("2w ago");
		expect(formatTimeAgo("2026-06-30T12:00:00Z", ref)).toBe("3mo ago");
		expect(formatTimeAgo("2024-09-30T12:00:00Z", ref)).toBe("2y ago");
		expect(formatTimeAgo("not a date", ref)).toBe("");
	});
});
