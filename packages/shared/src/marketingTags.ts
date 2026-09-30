/**
 * Validated marketing / measurement tag ids from store settings. One place
 * for the id formats so the storefront never injects a malformed id into a
 * third-party snippet (which can throw inline and block other scripts).
 */

export const META_PIXEL_ID_PATTERN = /^\d{6,20}$/;
export const GA4_MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/;
export const GTM_CONTAINER_ID_PATTERN = /^GTM-[A-Z0-9]{4,12}$/;
export const TIKTOK_PIXEL_ID_PATTERN = /^[A-Z0-9]{16,40}$/;

export interface MarketingTagSettings {
	metaPixelId?: string;
	googleAnalyticsId?: string;
	googleTagManagerId?: string;
	tiktokPixelId?: string;
	ga4ViaGtm?: boolean;
}

export interface MarketingTagIds {
	/** Empty string = not configured / invalid. */
	meta: string;
	ga4: string;
	gtm: string;
	tiktok: string;
}

function valid(value: string | undefined, pattern: RegExp, upper: boolean): string {
	const trimmed = (value ?? "").trim();
	const normalized = upper ? trimmed.toUpperCase() : trimmed;
	return pattern.test(normalized) ? normalized : "";
}

export function resolveMarketingTagIds(settings: MarketingTagSettings): MarketingTagIds {
	return {
		meta: valid(settings.metaPixelId, META_PIXEL_ID_PATTERN, false),
		ga4: valid(settings.googleAnalyticsId, GA4_MEASUREMENT_ID_PATTERN, true),
		gtm: valid(settings.googleTagManagerId, GTM_CONTAINER_ID_PATTERN, true),
		tiktok: valid(settings.tiktokPixelId, TIKTOK_PIXEL_ID_PATTERN, true),
	};
}

/**
 * GA4 runs as a tag inside the GTM container (admin toggle "GA4 is managed
 * inside GTM" + both IDs set): skip the direct gtag.js loader and direct
 * gtag events, push conversions to the `dataLayer` only.
 */
export function isGa4ManagedByGtm(ids: Pick<MarketingTagIds, "ga4" | "gtm">, settings: Pick<MarketingTagSettings, "ga4ViaGtm">): boolean {
	return settings.ga4ViaGtm === true && Boolean(ids.ga4 && ids.gtm);
}

export function hasAnyMarketingTag(ids: MarketingTagIds): boolean {
	return Boolean(ids.meta || ids.ga4 || ids.gtm || ids.tiktok);
}

/** Human names of the configured tags, for the privacy policy. */
export function marketingTagNames(ids: MarketingTagIds): string[] {
	return [ids.ga4 ? "Google Analytics 4" : "", ids.gtm ? "Google Tag Manager" : "", ids.meta ? "the Meta (Facebook) Pixel" : "", ids.tiktok ? "the TikTok Pixel" : ""].filter(
		Boolean,
	);
}
