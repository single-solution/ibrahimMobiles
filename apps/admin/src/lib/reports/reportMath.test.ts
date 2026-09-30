import { describe, expect, it } from "vitest";

import { grossMargin, percentOf, previousReportRange, REPORT_MAX_DAYS, resolveReportRange, sellThroughPercent, stockAgeBucket, stockAgeDays } from "./reportMath";

// 2026-09-30 10:00 in the default store zone (Asia/Karachi, UTC+5).
const NOW = new Date("2026-09-30T05:00:00.000Z");

describe("resolveReportRange", () => {
	it("defaults to this month in the store zone", () => {
		const range = resolveReportRange({}, NOW);
		expect(range).toMatchObject({ from: "2026-09-01", to: "2026-09-30", preset: "this-month" });
		expect(range.start.toISOString()).toBe("2026-08-31T19:00:00.000Z");
		expect(range.end.toISOString()).toBe("2026-09-30T19:00:00.000Z");
	});

	it("supports presets", () => {
		expect(resolveReportRange({ preset: "7d" }, NOW)).toMatchObject({ from: "2026-09-24", to: "2026-09-30" });
		expect(resolveReportRange({ preset: "last-month" }, NOW)).toMatchObject({ from: "2026-08-01", to: "2026-08-31" });
		expect(resolveReportRange({ preset: "bogus" }, NOW).preset).toBe("this-month");
	});

	it("uses custom dates inclusively, swaps and clamps", () => {
		expect(resolveReportRange({ from: "2026-09-10", to: "2026-09-05" }, NOW)).toMatchObject({ from: "2026-09-05", to: "2026-09-10", preset: null });
		const clamped = resolveReportRange({ from: "2020-01-01", to: "2026-09-30" }, NOW);
		expect(Math.round((clamped.end.getTime() - clamped.start.getTime()) / 86_400_000)).toBe(REPORT_MAX_DAYS);
	});

	it("builds the previous same-length window", () => {
		const range = resolveReportRange({ from: "2026-09-11", to: "2026-09-20" }, NOW);
		const previous = previousReportRange(range);
		expect(previous.end.toISOString()).toBe(range.start.toISOString());
		expect(previous.start.toISOString()).toBe("2026-08-31T19:00:00.000Z");
	});
});

describe("report maths", () => {
	it("computes sell-through, margin and shares", () => {
		expect(sellThroughPercent(3, 1)).toBe(75);
		expect(sellThroughPercent(0, 0)).toBeNull();
		expect(grossMargin(100_000, 80_000)).toEqual({ margin: 20_000, percent: 20 });
		expect(grossMargin(0, 0)).toEqual({ margin: 0, percent: null });
		expect(percentOf(1, 3)).toBe(33.3);
		expect(percentOf(1, 0)).toBeNull();
	});

	it("buckets stock age", () => {
		expect(stockAgeDays(new Date("2026-09-01T05:00:00.000Z"), NOW)).toBe(29);
		expect(stockAgeBucket(0)).toBe("0-30");
		expect(stockAgeBucket(31)).toBe("31-60");
		expect(stockAgeBucket(90)).toBe("61-90");
		expect(stockAgeBucket(400)).toBe("180+");
	});
});
