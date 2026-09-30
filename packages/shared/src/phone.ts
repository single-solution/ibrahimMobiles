/**
 * Phone-number rules for the store's country (`STORE_COUNTRY`).
 *
 * Customers enter phone numbers in many forms — "+92 320 4862403",
 * "0320-4862403", "923204862403", etc. We don't enforce a single format on
 * input (it would frustrate users) but we *do* need a canonical form for
 * comparing two numbers — e.g. matching an order's snapshot phone with the
 * one a tracker types in.
 *
 * Strategy: keep the trailing national subscriber digits ("3204862403" in
 * PK). That's the unique mobile portion and is robust to any common prefix
 * (`+92`, `92`, `0`).
 *
 * Rules are a per-country table; Pakistan (`PK`) is the implemented country.
 * An unsupported `STORE_COUNTRY` falls back to the PK rules — add an entry to
 * `PHONE_RULES_BY_COUNTRY` (and tests) before launching in another country.
 */

import { STORE_COUNTRY } from "./storeLocale";

interface PhoneCountryRules {
	/** Country calling code in E.164 form, e.g. `+92`. */
	callingCode: string;
	/** Length of the national subscriber portion used as identity. */
	subscriberDigits: number;
	/** Valid mobile subscriber portion (no country code / trunk prefix). */
	mobileSubscriberPattern: RegExp;
	/** Domestic trunk prefix dropped before the subscriber portion, e.g. `0`. */
	trunkPrefix: string;
	/** Example mobile number for input placeholders. */
	exampleMobile: string;
	/** Example digits-only WhatsApp number for input placeholders. */
	exampleWhatsapp: string;
}

const PHONE_RULES_BY_COUNTRY: Readonly<Record<string, PhoneCountryRules>> = {
	PK: {
		callingCode: "+92",
		// PK mobile numbers always end in a 10-digit subscriber portion:
		// `3` + operator digit + 8 digits.
		subscriberDigits: 10,
		mobileSubscriberPattern: /^3[0-5]\d{8}$/,
		trunkPrefix: "0",
		exampleMobile: "+92 300 1234567",
		exampleWhatsapp: "923001234567",
	},
};

/** The implemented fallback when `STORE_COUNTRY` has no rules yet. */
const FALLBACK_PHONE_COUNTRY = "PK";

const STORE_PHONE_RULES: PhoneCountryRules = PHONE_RULES_BY_COUNTRY[STORE_COUNTRY] ?? PHONE_RULES_BY_COUNTRY[FALLBACK_PHONE_COUNTRY]!;

/** Store country calling code in E.164 form, e.g. `+92`. */
export const STORE_PHONE_CALLING_CODE = STORE_PHONE_RULES.callingCode;
/** Placeholder example for phone inputs, e.g. `+92 300 1234567`. */
export const STORE_PHONE_EXAMPLE = STORE_PHONE_RULES.exampleMobile;
/** Placeholder example for WhatsApp-number inputs, e.g. `923001234567`. */
export const STORE_WHATSAPP_EXAMPLE = STORE_PHONE_RULES.exampleWhatsapp;

const SUBSCRIBER_DIGITS = STORE_PHONE_RULES.subscriberDigits;
const CALLING_CODE_DIGITS = STORE_PHONE_RULES.callingCode.replace(/\D/g, "");

/** Strip every non-digit character from `input` and return the remainder. */
function digitsOnly(input: string): string {
	return input.replace(/\D+/g, "");
}

/**
 * Returns the trailing subscriber digits (10 in PK), or `null` if there
 * aren't enough digits. Use this as the canonical phone identity.
 */
export function phoneFingerprint(input: string | null | undefined): string | null {
	if (!input) {
		return null;
	}
	const digits = digitsOnly(input);
	if (digits.length < SUBSCRIBER_DIGITS) {
		return null;
	}
	return digits.slice(-SUBSCRIBER_DIGITS);
}

/**
 * Normalise any accepted phone format to canonical E.164 — the store calling
 * code (`+92`) followed by the subscriber portion. Accepts every common shape the
 * same number can be typed in: "+92 321 4232028", "0321-4232028",
 * "0321 4232 028", "923214232028", "3214232028", etc. Returns `null` when
 * fewer than 10 digits are present.
 *
 * This is the single canonical form persisted on every write path (admin
 * customer create, storefront OTP upsert) so a customer resolves to the same
 * record no matter how they type their number.
 */
export function normalizePhoneNumber(input: string | null | undefined): string | null {
	const fingerprint = phoneFingerprint(input);
	if (!fingerprint) {
		return null;
	}
	return `${STORE_PHONE_CALLING_CODE}${fingerprint}`;
}

/** Subscriber portion of `raw` after stripping a calling code or trunk prefix. */
function subscriberPortion(raw: string): string {
	const digits = digitsOnly(raw);
	if (digits.length === CALLING_CODE_DIGITS.length + SUBSCRIBER_DIGITS && digits.startsWith(CALLING_CODE_DIGITS)) {
		return digits.slice(CALLING_CODE_DIGITS.length);
	}
	const trunk = STORE_PHONE_RULES.trunkPrefix;
	if (trunk && digits.length === trunk.length + SUBSCRIBER_DIGITS && digits.startsWith(trunk)) {
		return digits.slice(trunk.length);
	}
	return digits;
}

/**
 * True for a mobile number of the store country in any common shape — for
 * PK: `03xx xxxxxxx` (11 digits), `92 3xx xxxxxxx` / `+92…` (12 digits) or
 * bare `3xx xxxxxxx` (10 digits). Rejects landlines and arbitrary long digit
 * strings whose trailing digits happen to look like a mobile.
 */
export function isStoreMobileNumber(raw: string): boolean {
	const subscriber = subscriberPortion(raw);
	return subscriber.length === SUBSCRIBER_DIGITS && STORE_PHONE_RULES.mobileSubscriberPattern.test(subscriber) && phoneFingerprint(raw) === subscriber;
}

/** @deprecated Use `isStoreMobileNumber` — kept for existing imports (PK is the default store country). */
export const isPakistanMobileNumber = isStoreMobileNumber;

/**
 * International digits-only form (`923204862403`) of a store-country number
 * typed in any local shape — for messaging gateways. Other inputs are
 * returned as bare digits unchanged.
 */
export function toInternationalDigits(raw: string): string {
	const digits = digitsOnly(raw);
	const subscriber = subscriberPortion(raw);
	if (subscriber.length === SUBSCRIBER_DIGITS && subscriber !== digits) {
		return `${CALLING_CODE_DIGITS}${subscriber}`;
	}
	if (digits.length === SUBSCRIBER_DIGITS) {
		return `${CALLING_CODE_DIGITS}${digits}`;
	}
	return digits;
}

const WHATSAPP_MIN_DIGITS = 10;
const WHATSAPP_MAX_DIGITS = 15;

/** Digits-only international form for WhatsApp deep links (e.g. `923204862403`). */
export function normalizeWhatsappNumber(input: string): string {
	return input.replace(/\D/g, "");
}

export function isValidWhatsappNumber(digits: string): boolean {
	return digits.length >= WHATSAPP_MIN_DIGITS && digits.length <= WHATSAPP_MAX_DIGITS;
}
