import type { StatusTone } from "@/components/shared/StatusPill";
import { formatPrice, STORE_CURRENCY_SYMBOL, formatStoreDate } from "@store/shared";
import type { InquiryStatus } from "@store/db";

/** Inquiries surfaced on the mobile dashboard tile (server fetches more for desktop hooks). */
export const MOBILE_RECENT_INQUIRIES_COUNT = 5;
/** Trailing days of revenue plotted in the desktop KPI sparklines. */
export const SPARKLINE_DATA_POINTS = 12;

/** Pakistani crore — 10 million; locale-specific compact-money rendering. */
const RUPEES_PER_CRORE = 10_000_000;
/** Pakistani lakh — 100 thousand. */
const RUPEES_PER_LAKH = 100_000;
/** Threshold above which we render `<symbol> Nk` instead of full digits. */
const RUPEES_PER_THOUSAND = 1_000;

export const INQUIRY_TONE: Record<InquiryStatus, StatusTone> = {
	open: "info",
	"awaiting-customer": "warn",
	resolved: "success",
};

export const INQUIRY_LABEL: Record<InquiryStatus, string> = {
	open: "Open",
	"awaiting-customer": "Awaiting customer",
	resolved: "Resolved",
};

export const ORDER_STATUS_TONE: Record<string, StatusTone> = {
	"pending-payment": "warn",
	"awaiting-confirmation": "warn",
	confirmed: "info",
	dispatched: "accent",
	delivered: "success",
	cancelled: "danger",
	refunded: "danger",
};

export const ORDER_STATUS_LABEL: Record<string, string> = {
	"pending-payment": "Pending",
	"awaiting-confirmation": "To confirm",
	confirmed: "Confirmed",
	dispatched: "Dispatched",
	delivered: "Delivered",
	cancelled: "Cancelled",
	refunded: "Refunded",
};

export function compactRupees(rupees: number): string {
	if (rupees >= RUPEES_PER_CRORE) {
		return `${STORE_CURRENCY_SYMBOL} ${(rupees / RUPEES_PER_CRORE).toFixed(2).replace(/\.?0+$/, "")} Cr`;
	}
	if (rupees >= RUPEES_PER_LAKH) {
		return `${STORE_CURRENCY_SYMBOL} ${(rupees / RUPEES_PER_LAKH).toFixed(2).replace(/\.?0+$/, "")} L`;
	}
	if (rupees >= RUPEES_PER_THOUSAND) {
		return `${STORE_CURRENCY_SYMBOL} ${(rupees / RUPEES_PER_THOUSAND).toFixed(1).replace(/\.0$/, "")}k`;
	}
	return formatPrice(rupees);
}

/**
 * Shared grid for every desktop KPI strip on this page. Tighter than the
 * old `gap-4` spacing and breaks to 4-up at `lg:` (instead of `xl:`) so a
 * 13" laptop fits a full row without horizontal compromises. On 2xl
 * monitors all four cards still occupy comfortable widths — the constraint
 * is no longer the grid, it's the dashboard container.
 */
export const DESKTOP_KPI_GRID =
	"reveal-stagger grid grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--color-ink-100)] border border-[var(--color-ink-100)] rounded-[var(--radius-lg)] overflow-hidden shadow-[var(--shadow-sm)]";

/** Compact recent-inquiries count for the desktop right-rail panel. */
export const DESKTOP_RECENT_INQUIRIES_COUNT = 4;

export const DESKTOP_RECENT_ORDERS_COUNT = 5;
export const DESKTOP_RECENT_ACTIVITY_COUNT = 6;

export const KPI_FALLBACK_COUNT = 4;
export const INQUIRY_FALLBACK_COUNT = 5;

/** "2026-06-12" → "12 Jun". Anchored at midday so the label can't slip a day
 *  when the date-only string is parsed as UTC and then rendered in local time. */
export function formatDayLabel(isoDate: string): string {
	return formatStoreDate(`${isoDate}T12:00:00`, {
		day: "numeric",
		month: "short",
	});
}
