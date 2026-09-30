/**
 * Return / warranty / exchange claims — shared vocabulary, state machine and
 * eligibility rules. Client-safe: the storefront form, the admin queue and the
 * API handlers all import from here so labels and rules never drift.
 *
 * Lifecycle:
 *
 *   requested ─┬─▶ approved ──▶ received ─┬─▶ refunded ─┐
 *              │                          ├─▶ replaced ─┼─▶ closed
 *              │                          └─▶ repaired ─┘
 *              └─▶ rejected ───────────────────────────────▶ closed
 *
 * Eligibility (per order item, measured from the order's delivery time):
 *   - `return` / `exchange` — within the store's `moneybackDays`.
 *   - `warranty`            — within the item's warranty days.
 */

export const RETURN_REQUEST_TYPES = ["return", "warranty", "exchange"] as const;
export type ReturnRequestType = (typeof RETURN_REQUEST_TYPES)[number];

export const RETURN_REQUEST_TYPE_LABELS: Readonly<Record<ReturnRequestType, string>> = {
	return: "Return for refund",
	warranty: "Warranty claim",
	exchange: "Exchange",
};

export const RETURN_REQUEST_STATUSES = ["requested", "approved", "rejected", "received", "refunded", "replaced", "repaired", "closed"] as const;
export type ReturnRequestStatus = (typeof RETURN_REQUEST_STATUSES)[number];

export const RETURN_REQUEST_STATUS_LABELS: Readonly<Record<ReturnRequestStatus, string>> = {
	requested: "Requested",
	approved: "Approved",
	rejected: "Rejected",
	received: "Received",
	refunded: "Refunded",
	replaced: "Replaced",
	repaired: "Repaired",
	closed: "Closed",
};

/** Customer-facing explanation per status. */
export const RETURN_REQUEST_STATUS_DESCRIPTIONS: Readonly<Record<ReturnRequestStatus, string>> = {
	requested: "We received your request and will review it shortly.",
	approved: "Approved — please send or bring the item to us as instructed.",
	rejected: "We couldn't approve this request. Message us on WhatsApp for details.",
	received: "We received the item and are inspecting it.",
	refunded: "Your refund has been issued.",
	replaced: "A replacement is on its way.",
	repaired: "Your device has been repaired.",
	closed: "This request is closed.",
};

export const RETURN_REQUEST_REASONS = ["defective", "not-as-described", "wrong-item", "damaged-in-transit", "changed-mind", "battery", "screen", "other"] as const;
export type ReturnRequestReason = (typeof RETURN_REQUEST_REASONS)[number];

export const RETURN_REQUEST_REASON_LABELS: Readonly<Record<ReturnRequestReason, string>> = {
	defective: "Device is faulty",
	"not-as-described": "Not as described",
	"wrong-item": "Wrong item received",
	"damaged-in-transit": "Damaged in delivery",
	"changed-mind": "Changed my mind",
	battery: "Battery issue",
	screen: "Screen / display issue",
	other: "Something else",
};

const NEXT_STATUSES: Readonly<Record<ReturnRequestStatus, readonly ReturnRequestStatus[]>> = {
	requested: ["approved", "rejected"],
	approved: ["received"],
	rejected: ["closed"],
	received: ["refunded", "replaced", "repaired"],
	refunded: ["closed"],
	replaced: ["closed"],
	repaired: ["closed"],
	closed: [],
};

/** Statuses where the claim is still being worked on (counts toward quantity limits and the admin queue). */
export const OPEN_RETURN_REQUEST_STATUSES: readonly ReturnRequestStatus[] = ["requested", "approved", "received"];

/** Max photos a customer may attach. */
export const RETURN_REQUEST_MAX_PHOTOS = 4;
/** Max characters for the customer's description. */
export const RETURN_REQUEST_DETAILS_MAX_LENGTH = 1_000;
/** Max characters for one staff note. */
export const RETURN_REQUEST_NOTE_MAX_LENGTH = 1_000;
/** Max bytes for one customer photo (pre-signed direct upload). */
export const RETURN_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const RETURN_PHOTO_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ReturnPhotoContentType = (typeof RETURN_PHOTO_CONTENT_TYPES)[number];

export function isReturnRequestType(value: unknown): value is ReturnRequestType {
	return typeof value === "string" && (RETURN_REQUEST_TYPES as readonly string[]).includes(value);
}

export function isReturnRequestStatus(value: unknown): value is ReturnRequestStatus {
	return typeof value === "string" && (RETURN_REQUEST_STATUSES as readonly string[]).includes(value);
}

export function isReturnRequestReason(value: unknown): value is ReturnRequestReason {
	return typeof value === "string" && (RETURN_REQUEST_REASONS as readonly string[]).includes(value);
}

export function isReturnPhotoContentType(value: unknown): value is ReturnPhotoContentType {
	return typeof value === "string" && (RETURN_PHOTO_CONTENT_TYPES as readonly string[]).includes(value);
}

export function nextReturnRequestStatuses(from: ReturnRequestStatus): readonly ReturnRequestStatus[] {
	return NEXT_STATUSES[from] ?? [];
}

export function canTransitionReturnRequest(from: string, to: string): boolean {
	if (!isReturnRequestStatus(from) || !isReturnRequestStatus(to)) {
		return false;
	}
	return NEXT_STATUSES[from].includes(to);
}

export function isOpenReturnRequestStatus(status: string): boolean {
	return (OPEN_RETURN_REQUEST_STATUSES as readonly string[]).includes(status);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface ReturnWindowInput {
	type: ReturnRequestType;
	deliveredAt: Date | string | null | undefined;
	now?: Date;
	moneybackDays: number;
	warrantyDays: number;
}

export type ReturnWindowResult = { eligible: true; closesAt: Date } | { eligible: false; reason: string };

/** Whether a claim of `type` is still inside its window for one delivered item. */
export function resolveReturnWindow(input: ReturnWindowInput): ReturnWindowResult {
	if (!input.deliveredAt) {
		return { eligible: false, reason: "Returns and warranty claims open once the order is delivered." };
	}
	const deliveredAt = new Date(input.deliveredAt);
	if (Number.isNaN(deliveredAt.getTime())) {
		return { eligible: false, reason: "Returns and warranty claims open once the order is delivered." };
	}
	const days = input.type === "warranty" ? input.warrantyDays : input.moneybackDays;
	const windowDays = Number.isFinite(days) && days > 0 ? Math.floor(days) : 0;
	if (windowDays <= 0) {
		return { eligible: false, reason: input.type === "warranty" ? "This item has no warranty." : "Returns aren't offered on this order." };
	}
	const closesAt = new Date(deliveredAt.getTime() + windowDays * MS_PER_DAY);
	const now = input.now ?? new Date();
	if (now.getTime() > closesAt.getTime()) {
		return { eligible: false, reason: input.type === "warranty" ? "The warranty period for this item has ended." : "The return window for this order has closed." };
	}
	return { eligible: true, closesAt };
}

/**
 * Units of an order line still claimable: ordered quantity minus units already
 * in a non-rejected claim (open or completed). Never negative.
 */
export function remainingClaimableQuantity(orderedQuantity: number, claimedQuantities: readonly number[]): number {
	const claimed = claimedQuantities.reduce((sum, quantity) => sum + (Number.isFinite(quantity) && quantity > 0 ? Math.floor(quantity) : 0), 0);
	return Math.max(0, Math.floor(orderedQuantity) - claimed);
}

/** Short human reference for a claim, e.g. `RR-3F9A2C` (last 6 hex chars of the id). */
export function formatReturnRequestReference(id: string): string {
	return `RR-${id.slice(-6).toUpperCase()}`;
}
