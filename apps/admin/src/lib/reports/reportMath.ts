/**
 * Pure maths + date presets for the admin Reports page (unit-tested).
 * Aggregations live in `lib/server/reports.ts`.
 */
import { addStoreDays, addStoreMonths, startOfDay, startOfMonth, startOfYear, storeDateKeyToStart, toStoreDateKey } from "../server/dashboardDateBounds";

export const REPORT_PRESETS = ["7d", "30d", "this-month", "last-month", "90d", "this-year"] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

export const REPORT_PRESET_LABELS: Record<ReportPreset, string> = {
	"7d": "Last 7 days",
	"30d": "Last 30 days",
	"this-month": "This month",
	"last-month": "Last month",
	"90d": "Last 90 days",
	"this-year": "This year",
};

export interface ReportRange {
	/** Inclusive store-calendar dates `YYYY-MM-DD`. */
	from: string;
	to: string;
	/** `[start, end)` instants. */
	start: Date;
	end: Date;
	preset: ReportPreset | null;
}

/** Longest custom range — keeps the aggregations bounded. */
export const REPORT_MAX_DAYS = 400;
const MS_PER_DAY = 86_400_000;

function presetBounds(preset: ReportPreset, now: Date): { start: Date; end: Date } {
	const tomorrow = addStoreDays(startOfDay(now), 1);
	switch (preset) {
		case "7d":
			return { start: addStoreDays(tomorrow, -7), end: tomorrow };
		case "30d":
			return { start: addStoreDays(tomorrow, -30), end: tomorrow };
		case "90d":
			return { start: addStoreDays(tomorrow, -90), end: tomorrow };
		case "this-month":
			return { start: startOfMonth(now), end: tomorrow };
		case "last-month": {
			const thisMonth = startOfMonth(now);
			return { start: addStoreMonths(thisMonth, -1), end: thisMonth };
		}
		case "this-year":
			return { start: startOfYear(now), end: tomorrow };
		default: {
			const exhaustive: never = preset;
			throw new Error(`Unknown preset ${exhaustive as string}`);
		}
	}
}

/**
 * Resolve `?preset=` or `?from=&to=` (store dates) into a bounded range.
 * Defaults to "this month"; reversed ranges are swapped; longer than
 * `REPORT_MAX_DAYS` is clamped from the `to` side.
 */
export function resolveReportRange(params: { preset?: string | null; from?: string | null; to?: string | null }, now: Date = new Date()): ReportRange {
	const fromStart = storeDateKeyToStart(params.from);
	const toStart = storeDateKeyToStart(params.to);
	if (fromStart || toStart) {
		let start = fromStart ?? startOfMonth(toStart ?? now);
		let endDayStart = toStart ?? startOfDay(now);
		if (start > endDayStart) {
			[start, endDayStart] = [endDayStart, start];
		}
		let end = addStoreDays(endDayStart, 1);
		if ((end.getTime() - start.getTime()) / MS_PER_DAY > REPORT_MAX_DAYS) {
			start = addStoreDays(end, -REPORT_MAX_DAYS);
		}
		return { from: toStoreDateKey(start), to: toStoreDateKey(addStoreDays(end, -1)), start, end, preset: null };
	}
	const preset: ReportPreset = (REPORT_PRESETS as readonly string[]).includes(params.preset ?? "") ? (params.preset as ReportPreset) : "this-month";
	const { start, end } = presetBounds(preset, now);
	return { from: toStoreDateKey(start), to: toStoreDateKey(addStoreDays(end, -1)), start, end, preset };
}

/** Same-length window immediately before `range` (for "vs previous period"). */
export function previousReportRange(range: Pick<ReportRange, "start" | "end">): { start: Date; end: Date } {
	const days = Math.round((range.end.getTime() - range.start.getTime()) / MS_PER_DAY);
	return { start: addStoreDays(range.start, -days), end: range.start };
}

/** Sell-through % = sold / (sold + still on hand), 0–100 (null when nothing moved or stocked). */
export function sellThroughPercent(unitsSold: number, unitsOnHand: number): number | null {
	const denominator = unitsSold + Math.max(0, unitsOnHand);
	return denominator > 0 ? Math.round((unitsSold / denominator) * 1000) / 10 : null;
}

/** Gross margin on the lines that have a cost; `percent` of that revenue. */
export function grossMargin(revenueWithCost: number, cost: number): { margin: number; percent: number | null } {
	const margin = revenueWithCost - cost;
	return { margin, percent: revenueWithCost > 0 ? Math.round((margin / revenueWithCost) * 1000) / 10 : null };
}

/** Share (0–100, one decimal) — null for an empty denominator. */
export function percentOf(part: number, whole: number): number | null {
	return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

export const STOCK_AGE_BUCKETS = [
	{ id: "0-30", label: "0–30 days", maxDays: 30 },
	{ id: "31-60", label: "31–60 days", maxDays: 60 },
	{ id: "61-90", label: "61–90 days", maxDays: 90 },
	{ id: "91-180", label: "91–180 days", maxDays: 180 },
	{ id: "180+", label: "Over 180 days", maxDays: Number.POSITIVE_INFINITY },
] as const;

export type StockAgeBucketId = (typeof STOCK_AGE_BUCKETS)[number]["id"];

export function stockAgeDays(since: Date, now: Date): number {
	return Math.max(0, Math.floor((now.getTime() - since.getTime()) / MS_PER_DAY));
}

export function stockAgeBucket(days: number): StockAgeBucketId {
	return (STOCK_AGE_BUCKETS.find((bucket) => days <= bucket.maxDays) ?? STOCK_AGE_BUCKETS[STOCK_AGE_BUCKETS.length - 1]).id;
}
