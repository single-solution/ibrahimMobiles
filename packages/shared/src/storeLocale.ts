/**
 * Store locale — the single source for time zone, currency, number/date
 * locale, and country used across both apps.
 *
 * Values come from `NEXT_PUBLIC_*` env vars so they are identical on the
 * server and in the browser (Next inlines them at build time — they MUST be
 * referenced literally, never via `process.env[name]`). Defaults match the
 * original Pakistan deployment, so an unset env keeps today's behaviour.
 *
 * Changing any of these after launch changes customer-visible formatting and
 * calendar maths (order-number year, offer schedules, dashboard days), so set
 * them once before going live.
 */

function readEnv(value: string | undefined, fallback: string): string {
	const trimmed = value?.trim();
	return trimmed ? trimmed : fallback;
}

/** IANA zone for every store-local date (SSR and browser render the same). */
export const STORE_TIME_ZONE = readEnv(process.env.NEXT_PUBLIC_STORE_TIME_ZONE, "Asia/Karachi");

/** ISO 4217 currency code, e.g. `PKR` (feeds, structured data, `Intl`). */
export const STORE_CURRENCY = readEnv(process.env.NEXT_PUBLIC_STORE_CURRENCY, "PKR").toUpperCase();

/** Short symbol shown before amounts in the UI, e.g. `Rs` → `Rs 12,500`. */
export const STORE_CURRENCY_SYMBOL = readEnv(process.env.NEXT_PUBLIC_STORE_CURRENCY_SYMBOL, "Rs");

/** BCP 47 locale for number and date formatting, e.g. `en-PK`. */
export const STORE_LOCALE = readEnv(process.env.NEXT_PUBLIC_STORE_LOCALE, "en-PK");

/** ISO 3166-1 alpha-2 country the store sells in, e.g. `PK`. */
export const STORE_COUNTRY = readEnv(process.env.NEXT_PUBLIC_STORE_COUNTRY, "PK").toUpperCase();

/** Grouped snapshot of the store locale, for code that wants one object. */
export const STORE_LOCALE_CONFIG = Object.freeze({
	timeZone: STORE_TIME_ZONE,
	currency: STORE_CURRENCY,
	currencySymbol: STORE_CURRENCY_SYMBOL,
	locale: STORE_LOCALE,
	country: STORE_COUNTRY,
});

export type StoreLocaleConfig = typeof STORE_LOCALE_CONFIG;

const storeNumberFormatter = new Intl.NumberFormat(STORE_LOCALE, { maximumFractionDigits: 0 });

/** Whole-number formatting in the store locale, e.g. `12,500` (no symbol). */
export function formatStoreNumber(value: number): string {
	return storeNumberFormatter.format(value);
}

/** Amount with the store currency symbol, e.g. `Rs 12,500` (rounded to whole units). */
export function formatCurrencyAmount(amount: number): string {
	return `${STORE_CURRENCY_SYMBOL} ${formatStoreNumber(amount)}`;
}

/** Amount with the ISO code, e.g. `PKR 12,500` — for text feeds and AI surfaces. */
export function formatCurrencyCode(amount: number): string {
	return `${STORE_CURRENCY} ${formatStoreNumber(amount)}`;
}

/** `Intl.DateTimeFormat` pinned to the store locale and zone. */
export function storeDateTimeFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
	return new Intl.DateTimeFormat(STORE_LOCALE, { timeZone: STORE_TIME_ZONE, ...options });
}

/** `date.toLocaleString` in the store locale and zone. */
export function formatStoreDateTime(value: Date | string | number, options: Intl.DateTimeFormatOptions = {}): string {
	return new Date(value).toLocaleString(STORE_LOCALE, { timeZone: STORE_TIME_ZONE, ...options });
}

/** `date.toLocaleDateString` in the store locale and zone. */
export function formatStoreDate(value: Date | string | number, options: Intl.DateTimeFormatOptions = {}): string {
	return new Date(value).toLocaleDateString(STORE_LOCALE, { timeZone: STORE_TIME_ZONE, ...options });
}

/** `date.toLocaleTimeString` in the store locale and zone. */
export function formatStoreTime(value: Date | string | number, options: Intl.DateTimeFormatOptions = {}): string {
	return new Date(value).toLocaleTimeString(STORE_LOCALE, { timeZone: STORE_TIME_ZONE, ...options });
}
