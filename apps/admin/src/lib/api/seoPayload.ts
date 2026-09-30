/**
 * Shared parser for the optional `seo` subdocument carried by Product,
 * Category, Brand and Offer write endpoints. Returns either a sanitized
 * `SeoMeta` payload (suitable for `$set: { seo: ... }`) or a Response
 * representing a 400 validation failure. Returning `undefined` means the
 * caller didn't send a `seo` block at all and the current value should
 * remain untouched.
 */

import { badRequest, isValidationError, SEO_META_FIELD_LIMITS, validateString, type SeoMeta } from "@store/shared";

interface RawSeoInput {
	title?: unknown;
	description?: unknown;
	canonicalUrl?: unknown;
	ogImageUrl?: unknown;
	focusKeyword?: unknown;
	noindex?: unknown;
	nofollow?: unknown;
	faqs?: unknown;
}

/** Visible FAQ pairs (category / product). Blank rows are dropped; lengths clipped to the storage limits. */
function parseFaqs(raw: unknown): SeoMeta["faqs"] | Response {
	if (!Array.isArray(raw)) {
		return badRequest("`seo.faqs` must be an array.");
	}
	const faqs: NonNullable<SeoMeta["faqs"]> = [];
	for (const row of raw) {
		if (!row || typeof row !== "object") continue;
		const question = typeof (row as { question?: unknown }).question === "string" ? (row as { question: string }).question.trim() : "";
		const answer = typeof (row as { answer?: unknown }).answer === "string" ? (row as { answer: string }).answer.trim() : "";
		if (!question || !answer) continue;
		if (question.length > SEO_META_FIELD_LIMITS.faqQuestion || answer.length > SEO_META_FIELD_LIMITS.faqAnswer) {
			return badRequest(`FAQ questions must be ≤ ${SEO_META_FIELD_LIMITS.faqQuestion} and answers ≤ ${SEO_META_FIELD_LIMITS.faqAnswer} characters.`);
		}
		faqs.push({ question, answer });
	}
	if (faqs.length > SEO_META_FIELD_LIMITS.maxFaqs) {
		return badRequest(`At most ${SEO_META_FIELD_LIMITS.maxFaqs} FAQs.`);
	}
	return faqs;
}

export type SeoParseResult = { seo: SeoMeta } | { response: Response } | { skip: true };

function trimToUndef(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : undefined;
}

export function parseSeoPayload(raw: unknown): SeoParseResult {
	if (raw === undefined || raw === null) {
		return { skip: true };
	}
	if (typeof raw !== "object" || Array.isArray(raw)) {
		return { response: badRequest("`seo` must be an object.") };
	}
	const input = raw as RawSeoInput;
	const result: SeoMeta = {};

	if (input.title !== undefined && input.title !== null && input.title !== "") {
		const parsed = validateString(input.title, {
			label: "SEO title",
			max: SEO_META_FIELD_LIMITS.title,
			required: false,
		});
		if (isValidationError(parsed)) {
			return { response: badRequest(parsed.error) };
		}
		result.title = parsed;
	}
	if (input.description !== undefined && input.description !== null && input.description !== "") {
		const parsed = validateString(input.description, {
			label: "SEO description",
			max: SEO_META_FIELD_LIMITS.description,
			required: false,
		});
		if (isValidationError(parsed)) {
			return { response: badRequest(parsed.error) };
		}
		result.description = parsed;
	}
	const canonical = trimToUndef(input.canonicalUrl);
	if (canonical) {
		if (canonical.length > SEO_META_FIELD_LIMITS.canonicalUrl) {
			return { response: badRequest("Canonical URL is too long.") };
		}
		result.canonicalUrl = canonical;
	}
	const ogImage = trimToUndef(input.ogImageUrl);
	if (ogImage) {
		if (ogImage.length > SEO_META_FIELD_LIMITS.ogImageUrl) {
			return { response: badRequest("OG image URL is too long.") };
		}
		result.ogImageUrl = ogImage;
	}
	const focus = trimToUndef(input.focusKeyword);
	if (focus) {
		if (focus.length > SEO_META_FIELD_LIMITS.focusKeyword) {
			return { response: badRequest("Focus keyword is too long.") };
		}
		result.focusKeyword = focus;
	}
	if (input.noindex !== undefined) {
		result.noindex = Boolean(input.noindex);
	}
	if (input.nofollow !== undefined) {
		result.nofollow = Boolean(input.nofollow);
	}
	if (input.faqs !== undefined && input.faqs !== null) {
		const faqs = parseFaqs(input.faqs);
		if (faqs instanceof Response) {
			return { response: faqs };
		}
		if (faqs && faqs.length > 0) {
			result.faqs = faqs;
		}
	}

	return { seo: result };
}
