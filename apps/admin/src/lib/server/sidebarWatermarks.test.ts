import { describe, expect, it } from "vitest";

import { isSidebarSeenSection, resolveSeenWatermarkMs, SIDEBAR_UNSEEN_LOOKBACK_MS } from "./sidebarWatermarks";

const NOW = Date.UTC(2026, 8, 30, 12, 0, 0);

describe("resolveSeenWatermarkMs", () => {
	it("uses the stored watermark (rounded to the second)", () => {
		expect(resolveSeenWatermarkMs(new Date(NOW - 5_500), undefined, NOW)).toBe(NOW - 6_000);
	});

	it("falls back to account creation, clamped to the look-back window", () => {
		expect(resolveSeenWatermarkMs(undefined, new Date(NOW - 60_000), NOW)).toBe(NOW - 60_000);
		expect(resolveSeenWatermarkMs(undefined, new Date(NOW - 400 * 86_400_000), NOW)).toBe(NOW - SIDEBAR_UNSEEN_LOOKBACK_MS);
		expect(resolveSeenWatermarkMs(undefined, undefined, NOW)).toBe(NOW - SIDEBAR_UNSEEN_LOOKBACK_MS);
		expect(resolveSeenWatermarkMs(new Date(NOW - 400 * 86_400_000), undefined, NOW)).toBe(NOW - SIDEBAR_UNSEEN_LOOKBACK_MS);
	});

	it("never exceeds now (clock skew)", () => {
		expect(resolveSeenWatermarkMs(new Date(NOW + 60_000), undefined, NOW)).toBe(NOW);
	});

	it("validates sections", () => {
		expect(isSidebarSeenSection("orders")).toBe(true);
		expect(isSidebarSeenSection("inquiries")).toBe(false);
	});
});
