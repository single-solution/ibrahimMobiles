/**
 * Product reviews & ratings — pure helpers shared by the storefront, admin
 * and the `Review` model. Reviews come only from delivered orders (verified
 * purchase) and are shown after moderation; nothing here invents ratings.
 */

export const REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const REVIEW_RATING_MIN = 1;
export const REVIEW_RATING_MAX = 5;
export const REVIEW_TITLE_MAX_LENGTH = 120;
export const REVIEW_BODY_MAX_LENGTH = 2_000;
export const REVIEW_BODY_MIN_LENGTH = 10;
export const REVIEW_REPLY_MAX_LENGTH = 1_000;
/** Approved reviews rendered per PDP page. */
export const REVIEWS_PAGE_SIZE = 5;
/** Text left in place of scrubbed review content (anonymized customer). */
export const REVIEW_REMOVED_TEXT = "[removed]";

/** Order status at which items become reviewable. */
export const REVIEWABLE_ORDER_STATUS = "delivered";

export function isReviewStatus(value: unknown): value is ReviewStatus {
	return typeof value === "string" && (REVIEW_STATUSES as readonly string[]).includes(value);
}

// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;

/**
 * Plain-text sanitation for customer-authored review text: removes control /
 * bidi-override characters and anything tag-shaped, normalises line breaks
 * (max one blank line), collapses runs of spaces and caps the length.
 * The result is rendered as text (React escapes it) — never as HTML.
 */
export function sanitizeReviewText(input: unknown, maxLength: number): string {
	if (typeof input !== "string") return "";
	return input
		.replace(/\r\n?/g, "\n")
		.replace(CONTROL_CHARS, "")
		.replace(/<[^>]*>/g, "")
		.replace(/[<>]/g, "")
		.replace(/[ \t]+/g, " ")
		.replace(/ *\n */g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim()
		.slice(0, maxLength)
		.trim();
}

export interface ReviewInput {
	rating: number;
	title: string;
	body: string;
}

export type ReviewValidationResult = { ok: true; value: ReviewInput } | { ok: false; error: string };

export function validateReviewInput(raw: { rating?: unknown; title?: unknown; body?: unknown }): ReviewValidationResult {
	const rating = typeof raw.rating === "number" ? raw.rating : Number(raw.rating);
	if (!Number.isInteger(rating) || rating < REVIEW_RATING_MIN || rating > REVIEW_RATING_MAX) {
		return { ok: false, error: `Pick a rating from ${REVIEW_RATING_MIN} to ${REVIEW_RATING_MAX} stars.` };
	}
	const title = sanitizeReviewText(raw.title, REVIEW_TITLE_MAX_LENGTH).replace(/\n+/g, " ");
	const body = sanitizeReviewText(raw.body, REVIEW_BODY_MAX_LENGTH);
	if (body.length < REVIEW_BODY_MIN_LENGTH) {
		return { ok: false, error: `Tell us a little more — at least ${REVIEW_BODY_MIN_LENGTH} characters.` };
	}
	return { ok: true, value: { rating, title, body } };
}

export interface RatingSummary {
	/** Mean rating rounded to one decimal; 0 when there are no ratings. */
	average: number;
	count: number;
}

export function summarizeRatings(ratings: readonly number[]): RatingSummary {
	const valid = ratings.filter((rating) => Number.isFinite(rating) && rating >= REVIEW_RATING_MIN && rating <= REVIEW_RATING_MAX);
	if (valid.length === 0) return { average: 0, count: 0 };
	const sum = valid.reduce((total, rating) => total + rating, 0);
	return { average: Math.round((sum / valid.length) * 10) / 10, count: valid.length };
}

/** "Ayesha Khan" → "Ayesha K." — public attribution never shows full names or phones. */
export function reviewerDisplayName(fullName: string | null | undefined): string {
	const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return "Verified buyer";
	const first = parts[0]!.slice(0, 24);
	const lastInitial = parts.length > 1 ? ` ${parts[parts.length - 1]!.charAt(0).toUpperCase()}.` : "";
	return `${first}${lastInitial}`;
}

/** Path of the account order page section where the customer writes reviews. */
export function reviewRequestPath(orderNumber: string): string {
	return `/account/orders/${encodeURIComponent(orderNumber)}#reviews`;
}

/**
 * Absolute "review your order" link for customer messages (e.g. the
 * delivered WhatsApp). `siteUrl` is the storefront origin.
 */
export function reviewRequestUrl(siteUrl: string, orderNumber: string): string {
	return `${siteUrl.trim().replace(/\/+$/, "")}${reviewRequestPath(orderNumber)}`;
}

/** Star string for plain-text surfaces, e.g. `★★★★☆`. */
export function ratingStars(rating: number): string {
	const full = Math.max(0, Math.min(REVIEW_RATING_MAX, Math.round(rating)));
	return "★".repeat(full) + "☆".repeat(REVIEW_RATING_MAX - full);
}
