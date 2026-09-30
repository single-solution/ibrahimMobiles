/**
 * Bank-transfer payment proof rules (client-safe — the upload form and the
 * API share them). The screenshot goes straight to storage through the
 * customer-scoped presigned upload (`apps/web/src/lib/uploads/customerPresign.ts`),
 * which signs its Content-Type and exact size.
 */

export const PAYMENT_PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const PAYMENT_PROOF_MAX_MB = PAYMENT_PROOF_MAX_BYTES / (1024 * 1024);
export const PAYMENT_PROOF_REFERENCE_MAX_CHARS = 120;
export const PAYMENT_PROOF_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Error message for a file the client should refuse before uploading, or null. */
export function validatePaymentProofFile(input: { type: string; size: number }): string | null {
	if (!(PAYMENT_PROOF_CONTENT_TYPES as readonly string[]).includes(input.type)) {
		return "Upload a JPG, PNG or WebP screenshot.";
	}
	if (!Number.isFinite(input.size) || input.size < 1) {
		return "The screenshot file is empty.";
	}
	if (input.size > PAYMENT_PROOF_MAX_BYTES) {
		return `The screenshot must be ${PAYMENT_PROOF_MAX_MB} MB or smaller.`;
	}
	return null;
}

/** Trimmed, single-line, length-capped transfer reference (or undefined). */
export function sanitizePaymentReference(raw: unknown): string | undefined {
	if (typeof raw !== "string") {
		return undefined;
	}
	const cleaned = raw
		.replace(/[\r\n\t]+/g, " ")
		.replace(/\s{2,}/g, " ")
		.trim()
		.slice(0, PAYMENT_PROOF_REFERENCE_MAX_CHARS);
	return cleaned || undefined;
}
