import type { StatusTone } from "@/components/shared/StatusPill";

/** Debounce before a typed search is pushed to the URL (which refetches the seed). */
export const SEARCH_DEBOUNCE_MS = 300;

export const STATUS_TONE: Record<string, StatusTone> = {
	"pending-payment": "warn",
	"awaiting-confirmation": "warn",
	confirmed: "info",
	packed: "accent",
	dispatched: "accent",
	delivered: "success",
	cancelled: "danger",
	refunded: "danger",
	returned: "warn",
};

export const STATUS_LABELS: Record<string, string> = {
	"pending-payment": "Awaiting payment",
	"awaiting-confirmation": "Awaiting confirmation",
	confirmed: "Confirmed",
	packed: "Order packed",
	dispatched: "Dispatched",
	delivered: "Delivered",
	cancelled: "Cancelled",
	refunded: "Refunded",
	returned: "Returned",
};

export const STATUS_OPTIONS = ["pending-payment", "awaiting-confirmation", "confirmed", "packed", "dispatched", "delivered", "cancelled", "refunded", "returned"] as const;

export type StatusFilter = "all" | (typeof STATUS_OPTIONS)[number];
