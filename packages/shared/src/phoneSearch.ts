/**
 * Phone-aware admin search.
 *
 * Staff paste numbers in every shape ("0320-4862403", "+92 320 4862403",
 * "923204862403"), while stored numbers may be formatted differently. Every
 * order and customer therefore carries a normalized `phoneDigits` value — the
 * trailing subscriber digits from `phoneFingerprint` (10 in PK) — and search
 * compares against that:
 *
 *   - A full number (≥ subscriber digits) becomes an **equality** match on
 *     `phoneDigits` (index-friendly; last 10 digits, so any prefix matches).
 *   - A partial run of digits (4–9) becomes a substring match on
 *     `phoneDigits`, alongside the usual text search.
 *   - Anything with letters is plain text search.
 */

import { escapeRegex } from "./escapeRegex";
import { normalizePhoneNumber, phoneFingerprint } from "./phone";

/** Fewer digits than this are too ambiguous to treat as a phone search. */
export const MIN_PARTIAL_PHONE_DIGITS = 4;

/** Characters people type around phone digits. */
const PHONE_LIKE_PATTERN = /^[\d\s+\-().]+$/;

export interface PhoneSearchTerms {
	/** Trailing subscriber digits when the query is a full number. */
	fingerprint: string | null;
	/** Digit run for a partial number (no full fingerprint). */
	partialDigits: string | null;
}

const NO_PHONE: PhoneSearchTerms = { fingerprint: null, partialDigits: null };

export function parsePhoneSearch(query: string | null | undefined): PhoneSearchTerms {
	const trimmed = (query ?? "").trim();
	if (!trimmed || !PHONE_LIKE_PATTERN.test(trimmed)) {
		return NO_PHONE;
	}
	const fingerprint = phoneFingerprint(trimmed);
	if (fingerprint) {
		return { fingerprint, partialDigits: null };
	}
	const digits = trimmed.replace(/\D+/g, "");
	if (digits.length >= MIN_PARTIAL_PHONE_DIGITS) {
		return { fingerprint: null, partialDigits: digits };
	}
	return NO_PHONE;
}

/** Unique normalized digits for several phone fields (e.g. customer + recipient). */
export function collectPhoneDigits(phones: ReadonlyArray<string | null | undefined>): string[] {
	const out = new Set<string>();
	for (const phone of phones) {
		const digits = phoneFingerprint(phone);
		if (digits) out.add(digits);
	}
	return [...out];
}

export interface PhoneSearchClauseOptions {
	/** Field holding normalized digits (string or string[]), e.g. `phoneDigits`. */
	digitsField: string;
	/** Optional field already stored in canonical E.164 (e.g. `Customer.phoneNumber`). */
	e164Field?: string;
}

/**
 * Mongo `$or` clauses for the phone part of a search. Empty when the query is
 * not phone-like.
 */
export function buildPhoneSearchClauses(terms: PhoneSearchTerms, options: PhoneSearchClauseOptions): Record<string, unknown>[] {
	if (terms.fingerprint) {
		const clauses: Record<string, unknown>[] = [{ [options.digitsField]: terms.fingerprint }];
		const e164 = options.e164Field ? normalizePhoneNumber(terms.fingerprint) : null;
		if (options.e164Field && e164) {
			clauses.push({ [options.e164Field]: e164 });
		}
		return clauses;
	}
	if (terms.partialDigits) {
		return [{ [options.digitsField]: { $regex: escapeRegex(terms.partialDigits) } }];
	}
	return [];
}

/**
 * `phoneDigits` to `$set` for a Mongo update that writes `phoneNumber`
 * (top-level, `$set` or `$setOnInsert`). Returns `undefined` when the update
 * doesn't touch the phone. Used by the Customer query middleware.
 */
export function phoneDigitsForUpdate(
	update: Record<string, unknown> | null | undefined,
	field = "phoneNumber",
): { operator: "$set" | "$setOnInsert"; digits: string | null } | undefined {
	if (!update || typeof update !== "object") {
		return undefined;
	}
	const read = (container: unknown): string | undefined => {
		if (!container || typeof container !== "object") return undefined;
		const value = (container as Record<string, unknown>)[field];
		return typeof value === "string" ? value : undefined;
	};
	const direct = read(update);
	if (direct !== undefined) return { operator: "$set", digits: phoneFingerprint(direct) };
	const set = read(update.$set);
	if (set !== undefined) return { operator: "$set", digits: phoneFingerprint(set) };
	const insert = read(update.$setOnInsert);
	if (insert !== undefined) return { operator: "$setOnInsert", digits: phoneFingerprint(insert) };
	return undefined;
}

/**
 * Phone digits written by an Order update (`customerSnapshot.phoneNumber` /
 * `address.phoneNumber`, dotted or as whole sub-documents, direct or `$set`).
 * `touched` is false when the update leaves both phones alone. Lets the
 * Order query middleware keep `phoneDigits` in step — including clearing it
 * when an anonymization scrubs the phones.
 */
export function phoneDigitsFromOrderUpdate(update: Record<string, unknown> | null | undefined): { touched: boolean; digits: string[] } {
	if (!update || typeof update !== "object") {
		return { touched: false, digits: [] };
	}
	const values: Array<string | null | undefined> = [];
	let touched = false;
	const scan = (container: unknown) => {
		if (!container || typeof container !== "object") return;
		const record = container as Record<string, unknown>;
		for (const parent of ["customerSnapshot", "address"]) {
			const dotted = `${parent}.phoneNumber`;
			if (dotted in record) {
				touched = true;
				values.push(typeof record[dotted] === "string" ? (record[dotted] as string) : null);
			}
			if (parent in record) {
				touched = true;
				const sub = record[parent];
				const phone = sub && typeof sub === "object" ? (sub as Record<string, unknown>).phoneNumber : undefined;
				values.push(typeof phone === "string" ? phone : null);
			}
		}
	};
	scan(update);
	scan(update.$set);
	return { touched, digits: collectPhoneDigits(values) };
}
