/**
 * Cell formatters for admin CSV exports (pure — unit-tested).
 *
 * Dates are written as sortable store-local `YYYY-MM-DD HH:mm` (in
 * `STORE_TIME_ZONE`) so a spreadsheet shows the same wall-clock time staff
 * see in the admin; amounts are plain whole numbers (no symbol / separators)
 * so they stay numeric.
 */
import { storeDateTimeFormat } from "@store/shared";

const CSV_DATE_TIME = storeDateTimeFormat({ year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", numberingSystem: "latn" });

export function csvStoreDateTime(value: Date | string | number | null | undefined): string {
	if (value === null || value === undefined || value === "") {
		return "";
	}
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) {
		return "";
	}
	const parts = Object.fromEntries(CSV_DATE_TIME.formatToParts(date).map((part) => [part.type, part.value]));
	return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export function csvWholeNumber(value: number | null | undefined): number | "" {
	return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : "";
}

/** `storage=128gb; color=blue|black` — deterministic attribute summary. */
export function csvAttributes(attributes: Record<string, string | string[]> | null | undefined, display?: Record<string, string> | null): string {
	return Object.entries(attributes ?? {})
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([slug, value]) => `${slug}=${display?.[slug] ?? (Array.isArray(value) ? value.join("|") : value)}`)
		.join("; ");
}
