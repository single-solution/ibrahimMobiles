import type { AnalyticsPeriod } from "./analyticsTypes";

export function getPeriodStartDate(period: AnalyticsPeriod): { start: Date; previousStart: Date } {
	const now = new Date();
	let ms = 24 * 60 * 60 * 1000;
	if (period === "7d") ms = 7 * 24 * 60 * 60 * 1000;
	if (period === "30d") ms = 30 * 24 * 60 * 60 * 1000;
	if (period === "90d") ms = 90 * 24 * 60 * 60 * 1000;

	const start = new Date(now.getTime() - ms);
	const previousStart = new Date(now.getTime() - ms * 2);
	return { start, previousStart };
}

export function formatRelativeTime(date: Date): string {
	const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
	if (diffSec < 60) return `${diffSec}s ago`;
	const diffMin = Math.floor(diffSec / 60);
	if (diffMin < 60) return `${diffMin}m ago`;
	const diffHour = Math.floor(diffMin / 60);
	if (diffHour < 24) return `${diffHour}h ago`;
	return `${Math.floor(diffHour / 24)}d ago`;
}

export function calculateP75(values: number[]): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const index = Math.floor(sorted.length * 0.75);
	return sorted[Math.min(index, sorted.length - 1)] ?? 0;
}
