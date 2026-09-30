/**
 * Resolve the global SEO settings the storefront cares about. The values
 * live in the `Setting` collection and are merged here with the runtime fallbacks used by
 * `composeSeoMeta`.
 *
 * This helper is deliberately separate from `StoreSettings`:
 *   - `StoreSettings` carries the strongly-typed branding/contact/policy
 *     bundle baked into the bundle.
 *   - SEO has loose, optional, admin-only values (templates, defaults,
 *     org block) that we don't want to leak into every storefront
 *     component prop tree.
 *
 * Reads come from the shared cached settings entries in `cached.ts`
 * (1h, `settings` tag — admin SEO saves bust it via `/api/revalidate`).
 */

import { cache } from "react";

import { logger, resolvePublicSiteUrl, type StoredImage, type StoreSettings } from "@store/shared";

import { getStoreSettingsCached, getStorefrontSettingDocsCached } from "@/lib/core/cached";
import type { SeoSettings } from "./composeSeoMeta";

const SEO_KEY_PREFIXES = ["seo.", "store.logo", "store.favicon"] as const;

function asString(value: unknown, fallback = ""): string {
	if (typeof value === "string") return value;
	return fallback;
}

function isStoredImage(value: unknown): value is StoredImage {
	if (!value || typeof value !== "object") return false;
	const imageValue = value as Record<string, unknown>;
	return (
		typeof imageValue.blurDataURL === "string" &&
		typeof imageValue.alt === "string" &&
		!!imageValue.variants &&
		typeof (imageValue.variants as Record<string, unknown>).detail === "string"
	);
}

function seoSettingsFromStore(store: StoreSettings, map: Map<string, unknown>): SeoSettings {
	const ogImageDefault = map.get("seo.ogImageDefault");
	const storeLogo = map.get("store.logo");
	const fallbackOgUrl =
		store.brandLogoLight.trim() ||
		store.brandLogoDark.trim() ||
		"" ||
		(isStoredImage(ogImageDefault) ? ogImageDefault.variants.detail : isStoredImage(storeLogo) ? storeLogo.variants.detail : "") ||
		"";

	return {
		siteName: store.siteName,
		siteTagline: store.siteTagline,
		siteUrl: resolvePublicSiteUrl(store.publicSiteUrl),
		seoStoreName: asString(map.get("seo.storeName"), ""),
		titleTemplate: asString(map.get("seo.titleTemplate"), "{title} | {storeName}"),
		defaultDescription: asString(map.get("seo.defaultDescription"), store.siteTagline),
		defaultOgImageUrl: fallbackOgUrl,
	};
}

export const getSeoSettings = cache(async (): Promise<SeoSettings> => {
	const store = await getStoreSettingsCached();
	try {
		const docs = await getStorefrontSettingDocsCached();
		const map = new Map(docs.map((doc) => [doc.key, doc.value]));
		return seoSettingsFromStore(store, map);
	} catch (error) {
		logger.error({ error }, "seo-settings: load failed, using store fallbacks");
		return seoSettingsFromStore(store, new Map());
	}
});

// The set of Setting keys this helper reads — exported so admin write
// paths can include them in cache-bust decisions.
export const SEO_SETTING_KEY_PREFIXES = SEO_KEY_PREFIXES;
