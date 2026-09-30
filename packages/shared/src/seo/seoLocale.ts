/**
 * Locale helpers for SEO output (`<html lang>`, `og:locale`, country names in
 * copy). Everything derives from `storeLocale.ts` so a non-Pakistan deploy
 * only changes env vars, never SEO code.
 */

import { STORE_COUNTRY, STORE_LOCALE } from "../storeLocale";

/** BCP 47 tag for `<html lang>` / `inLanguage`, e.g. `en-PK`. */
export function seoLanguageTag(locale: string = STORE_LOCALE): string {
	return locale.trim() || "en";
}

/** Open Graph wants `ll_CC` (underscore), e.g. `en_PK`. */
export function openGraphLocale(locale: string = STORE_LOCALE): string {
	const [language, region] = seoLanguageTag(locale).split(/[-_]/);
	return region ? `${language.toLowerCase()}_${region.toUpperCase()}` : language.toLowerCase();
}

/** English display name for the store country (`PK` → `Pakistan`); the code when unknown. */
export function storeCountryName(country: string = STORE_COUNTRY): string {
	try {
		return new Intl.DisplayNames(["en"], { type: "region" }).of(country.toUpperCase()) ?? country;
	} catch {
		return country;
	}
}
