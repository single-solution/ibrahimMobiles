import { COMMON_PASSWORD_STEMS, COMMON_PASSWORD_SUFFIXES } from "./commonPasswords";

/**
 * Policy for **newly chosen** admin passwords (account change, reset, team
 * invite). Sign-in never applies it, so existing shorter passwords keep
 * working until the next change.
 *
 *  - 12–128 characters (length beats composition rules — NIST SP 800-63B).
 *  - Not a common / breached password or a trivial variant of one.
 *  - Not built from the user's own email / name.
 *  - Not a run of one character, a sequence, or a keyboard walk.
 */

export const NEW_PASSWORD_MIN_CHARS = 12;
export const NEW_PASSWORD_MAX_CHARS = 128;

const STEMS = new Set(COMMON_PASSWORD_STEMS);
const LEET_MAP: Record<string, string> = { "@": "a", "4": "a", "3": "e", "1": "i", "!": "i", "0": "o", $: "s", "5": "s", "7": "t", "+": "t", "8": "b", "9": "g" };
const KEYBOARD_ROWS = ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm", "abcdefghijklmnopqrstuvwxyz"];
const TRAILING_NOISE = /[\d\W_]+$/;
const LEADING_NOISE = /^[\d\W_]+/;
const YEAR_SUFFIX = /(19|20)\d{2}[\W_]*$/;
const MIN_TERM_LENGTH = 4;
/** Suffix / prefix runs longer than this are treated as entropy, not decoration. */
const MAX_NOISE_CHARS = 8;
/** Pattern checks (sequence / repetition) only apply to candidates this long. */
const MIN_PATTERN_LENGTH = 6;

function deLeet(value: string): string {
	return [...value].map((char) => LEET_MAP[char] ?? char).join("");
}

/** Whether `value` is `unit` repeated (≥ 2×), e.g. "passwordpassword". */
function isRepetitionOf(value: string, unit: string): boolean {
	return unit.length > 0 && value.length >= unit.length * 2 && value.length % unit.length === 0 && unit.repeat(value.length / unit.length) === value;
}

function isRepeatedStem(value: string): boolean {
	for (let length = 1; length <= value.length / 2; length++) {
		const unit = value.slice(0, length);
		if (isRepetitionOf(value, unit) && (length <= 3 || STEMS.has(unit))) {
			return true;
		}
	}
	return false;
}

/** Keyboard walk / alphabet or digit sequence (either direction), e.g. "1234567890ab", "qwertyuiopas". */
function isSequential(value: string): boolean {
	const compact = value.toLowerCase();
	for (const row of KEYBOARD_ROWS) {
		const doubled = row + row;
		const reversed = [...doubled].reverse().join("");
		if (doubled.includes(compact) || reversed.includes(compact)) {
			return true;
		}
	}
	// Chains of keyboard rows ("qwertyuiopasdfgh") — every char advances along a row.
	const joined = KEYBOARD_ROWS.slice(0, 4).join("");
	return compact.length >= 8 && joined.includes(compact);
}

/** Strip up to `MAX_NOISE_CHARS` of digits / symbols from one end (longer runs are real entropy). */
function stripNoise(value: string, pattern: RegExp): string {
	const match = pattern.exec(value);
	if (!match || match[0].length > MAX_NOISE_CHARS) {
		return value;
	}
	return pattern === LEADING_NOISE ? value.slice(match[0].length) : value.slice(0, value.length - match[0].length);
}

function stemCandidates(password: string): string[] {
	const lower = password.toLowerCase();
	const withoutYear = lower.replace(YEAR_SUFFIX, "");
	const stripped = [lower, withoutYear, stripNoise(lower, TRAILING_NOISE), stripNoise(withoutYear, TRAILING_NOISE), stripNoise(stripNoise(lower, LEADING_NOISE), TRAILING_NOISE)];
	const variants = new Set<string>();
	// Strip decoration first, then de-leet the stem ("P@ssw0rd2026" → "p@ssw0rd" → "password").
	for (const candidate of [...stripped, ...stripped.map(deLeet)]) {
		const cleaned = candidate.replace(/[\s_.-]+/g, "");
		if (cleaned) {
			variants.add(cleaned);
		}
	}
	return [...variants];
}

export interface PasswordPolicyContext {
	/** Personal terms to reject (email, name) — split into words internally. */
	userInputs?: ReadonlyArray<string | undefined | null>;
}

function personalTerms(inputs: PasswordPolicyContext["userInputs"]): string[] {
	const terms = new Set<string>();
	for (const input of inputs ?? []) {
		if (!input) {
			continue;
		}
		const lower = input.toLowerCase();
		const local = lower.includes("@") ? lower.slice(0, lower.indexOf("@")) : lower;
		for (const part of [local, ...local.split(/[^a-z0-9]+/)]) {
			if (part.length >= MIN_TERM_LENGTH) {
				terms.add(part);
			}
		}
	}
	return [...terms];
}

/** Whether a password is a common / trivially guessable choice. */
export function isCommonPassword(password: string, context: PasswordPolicyContext = {}): boolean {
	const lower = password.toLowerCase();
	if (/^(.)\1+$/.test(lower) || isSequential(lower)) {
		return true;
	}
	for (const suffix of COMMON_PASSWORD_SUFFIXES) {
		if (suffix && lower.endsWith(suffix) && STEMS.has(lower.slice(0, lower.length - suffix.length))) {
			return true;
		}
	}
	const candidates = stemCandidates(password);
	for (const candidate of candidates) {
		if (STEMS.has(candidate)) {
			return true;
		}
		if (candidate.length >= MIN_PATTERN_LENGTH && (isRepeatedStem(candidate) || isSequential(candidate) || /^(.)\1+$/.test(candidate))) {
			return true;
		}
	}
	const terms = personalTerms(context.userInputs);
	if (terms.length > 0) {
		for (const candidate of candidates) {
			if (terms.some((term) => candidate === term || isRepetitionOf(candidate, term))) {
				return true;
			}
		}
	}
	return false;
}

/** Validate a newly chosen password. Returns the password or `{ error }`. */
export function validateNewPassword(value: unknown, context: PasswordPolicyContext & { label?: string } = {}): string | { error: string } {
	const label = context.label ?? "Password";
	if (typeof value !== "string" || value.length === 0) {
		return { error: `${label} is required.` };
	}
	if (value.length < NEW_PASSWORD_MIN_CHARS) {
		return { error: `${label} must be at least ${NEW_PASSWORD_MIN_CHARS} characters.` };
	}
	if (value.length > NEW_PASSWORD_MAX_CHARS) {
		return { error: `${label} must be at most ${NEW_PASSWORD_MAX_CHARS} characters.` };
	}
	if (isCommonPassword(value, context)) {
		return { error: `${label} is too common or easy to guess — try a longer phrase of unrelated words.` };
	}
	return value;
}
