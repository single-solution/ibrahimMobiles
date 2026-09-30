/**
 * Log-safe masking helpers. Use these whenever a phone number or email has
 * to appear in a log line so PII never lands in log storage verbatim.
 */

/** Visible trailing digits on a masked phone. */
const MASK_PHONE_VISIBLE_DIGITS = 4;
/** Visible leading characters of an email local part. */
const MASK_EMAIL_VISIBLE_CHARS = 1;

/** `+923204862403` → `***2403`. Returns `***` when fewer than 4 digits. */
export function maskPhone(input: string | null | undefined): string {
	const digits = (input ?? "").replace(/\D+/g, "");
	if (digits.length < MASK_PHONE_VISIBLE_DIGITS) {
		return "***";
	}
	return `***${digits.slice(-MASK_PHONE_VISIBLE_DIGITS)}`;
}

/** `ibrahim@example.com` → `i***@example.com`. Returns `***` for non-emails. */
export function maskEmail(input: string | null | undefined): string {
	const value = (input ?? "").trim();
	const at = value.lastIndexOf("@");
	if (at <= 0 || at === value.length - 1) {
		return "***";
	}
	return `${value.slice(0, MASK_EMAIL_VISIBLE_CHARS)}***${value.slice(at)}`;
}
