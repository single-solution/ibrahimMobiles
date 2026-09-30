/**
 * IMEI / serial number rules for order lines (client-safe).
 *
 * Staff record one IMEI or serial per unit when packing. A value that looks
 * like an IMEI (15 digits once spaces/dashes are removed) must pass the Luhn
 * check — the usual way a mistyped IMEI is caught. Anything else (accessory
 * serials, MAC-style ids) is accepted as a free-form serial.
 */

export const IMEI_LENGTH = 15;
export const SERIAL_MAX_CHARS = 64;
const SERIAL_ALLOWED_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ./:_-]*$/;
const IMEI_SEPARATORS = /[\s-]+/g;
const DECIMAL_RADIX = 10;
const LUHN_DOUBLE_OVERFLOW = 9;

/** Luhn (mod 10) check over a digit string. */
export function isLuhnValid(digits: string): boolean {
	if (!/^\d+$/.test(digits)) {
		return false;
	}
	let sum = 0;
	let doubleIt = false;
	for (let index = digits.length - 1; index >= 0; index -= 1) {
		let digit = Number.parseInt(digits[index] ?? "0", DECIMAL_RADIX);
		if (doubleIt) {
			digit *= 2;
			if (digit > LUHN_DOUBLE_OVERFLOW) {
				digit -= LUHN_DOUBLE_OVERFLOW;
			}
		}
		sum += digit;
		doubleIt = !doubleIt;
	}
	return sum % DECIMAL_RADIX === 0;
}

/** True when the value is 15 digits once spaces/dashes are stripped. */
export function looksLikeImei(value: string): boolean {
	return new RegExp(`^\\d{${IMEI_LENGTH}}$`).test(value.replace(IMEI_SEPARATORS, ""));
}

export type SerialValidation = { ok: true; value: string; isImei: boolean } | { ok: false; error: string };

/** Normalise + validate one IMEI/serial. IMEIs are stored as bare digits. */
export function validateSerial(raw: string): SerialValidation {
	const trimmed = raw.trim().replace(/\s{2,}/g, " ");
	if (!trimmed) {
		return { ok: false, error: "Enter an IMEI or serial number." };
	}
	if (looksLikeImei(trimmed)) {
		const digits = trimmed.replace(IMEI_SEPARATORS, "");
		if (!isLuhnValid(digits)) {
			return { ok: false, error: `IMEI ${digits} fails the check digit — re-check the number.` };
		}
		return { ok: true, value: digits, isImei: true };
	}
	if (trimmed.length > SERIAL_MAX_CHARS) {
		return { ok: false, error: `Serial numbers can be at most ${SERIAL_MAX_CHARS} characters.` };
	}
	if (!SERIAL_ALLOWED_PATTERN.test(trimmed)) {
		return { ok: false, error: "Serial numbers may only use letters, digits, spaces and . / : _ -" };
	}
	return { ok: true, value: trimmed, isImei: false };
}

export type SerialListValidation = { ok: true; serials: string[] } | { ok: false; error: string };

/**
 * Validate the serials entered for one order line: at most one per unit,
 * blanks dropped, each value valid, no duplicates within the line.
 */
export function validateLineSerials(raw: readonly string[], quantity: number): SerialListValidation {
	const serials: string[] = [];
	for (const entry of raw) {
		if (typeof entry !== "string" || !entry.trim()) {
			continue;
		}
		const result = validateSerial(entry);
		if (!result.ok) {
			return result;
		}
		if (serials.includes(result.value)) {
			return { ok: false, error: `${result.value} is entered twice.` };
		}
		serials.push(result.value);
	}
	if (serials.length > quantity) {
		return { ok: false, error: `Only ${quantity} IMEI/serial ${quantity === 1 ? "number is" : "numbers are"} needed for this line.` };
	}
	return { ok: true, serials };
}

/** Units on a line that still need an IMEI/serial. */
export function missingSerialCount(line: { quantity: number; serials?: readonly string[] }): number {
	return Math.max(0, line.quantity - (line.serials?.filter((serial) => serial.trim()).length ?? 0));
}

const PHONE_CATEGORY_PATTERN = /phone|mobile|smartphone/i;

/**
 * Whether a category's items need an IMEI/serial before dispatch. An explicit
 * admin choice wins; otherwise phone-like categories (slug or label mentions
 * phone / mobile) default to required and everything else to optional.
 */
export function resolveCategoryRequiresSerial(category: { slug?: string; label?: string; requiresSerial?: boolean | null }): boolean {
	if (typeof category.requiresSerial === "boolean") {
		return category.requiresSerial;
	}
	return PHONE_CATEGORY_PATTERN.test(category.slug ?? "") || PHONE_CATEGORY_PATTERN.test(category.label ?? "");
}
