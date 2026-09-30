/**
 * Store identity for site-wide structured data (Organization, LocalBusiness,
 * WebSite) plus the crawl-policy settings robots.txt reads.
 *
 * Everything comes from admin settings — the storefront never invents NAP
 * (name / address / phone), hours or coordinates. Unset → omitted.
 *
 * Cached cross-request (1h, `settings` tag — admin SEO saves bust it) and
 * per render.
 */

import { unstable_cache } from "next/cache";
import { cache } from "react";

import { connectDB, Setting as SettingModel } from "@store/db";
import {
	LOCAL_BUSINESS_TYPES,
	logger,
	resolvePublicSiteUrl,
	STORE_COUNTRY,
	STORE_CURRENCY,
	STORE_LOCALE,
	type LocalBusinessType,
	type StoredImage,
	type StructuredDataStore,
} from "@store/shared";

import { CACHE_TAGS, getStoreSettingsCached, STOREFRONT_CACHE_TAG, STOREFRONT_CACHE_TTL_SECONDS } from "@/lib/core/cached";

const SEO_IDENTITY_KEYS = [
	"seo.storeName",
	"seo.defaultDescription",
	"seo.ogImageDefault",
	"store.logo",
	"seo.organization.legalName",
	"seo.organization.contactPhone",
	"seo.organization.contactEmail",
	"seo.organization.address",
	"seo.organization.geo",
	"seo.organization.businessType",
	"seo.organization.priceRange",
	"seo.organization.sameAs",
	"seo.robotsDisallow",
	"seo.aiTrainingCrawlers",
] as const;

const loadSeoIdentityDocs = unstable_cache(
	async (): Promise<Array<{ key: string; value: unknown }>> => {
		await connectDB();
		const docs = await SettingModel.find({ key: { $in: SEO_IDENTITY_KEYS } })
			.select({ _id: 0, key: 1, value: 1 })
			.lean<Array<{ key: string; value: unknown }>>();
		return docs.map((doc) => ({ key: doc.key, value: doc.value }));
	},
	["storefront-seo-identity-v1"],
	{ revalidate: STOREFRONT_CACHE_TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG, CACHE_TAGS.settings] },
);

const getSeoIdentityMap = cache(async (): Promise<Map<string, unknown>> => {
	try {
		return new Map((await loadSeoIdentityDocs()).map((doc) => [doc.key, doc.value]));
	} catch (error) {
		logger.error({ error }, "seo-identity: settings load failed, using store settings only");
		return new Map();
	}
});

function str(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

function field(value: unknown, key: string): string {
	if (!value || typeof value !== "object") return "";
	const raw = (value as Record<string, unknown>)[key];
	return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

function storedImageDetail(value: unknown): string {
	if (!value || typeof value !== "object") return "";
	const variants = (value as Partial<StoredImage>).variants;
	return typeof variants?.detail === "string" ? variants.detail : "";
}

function parseGeo(value: unknown): StructuredDataStore["geo"] {
	if (!value || typeof value !== "object") return undefined;
	const latitude = Number((value as Record<string, unknown>).latitude);
	const longitude = Number((value as Record<string, unknown>).longitude);
	return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : undefined;
}

function parseUrlList(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && /^https?:\/\//i.test(entry.trim())).map((entry) => entry.trim()) : [];
}

/**
 * Street: explicit `seo.organization.address.street` (legacy) else store
 * address line 1. Line 2 is free text ("Garhi Shahu, Lahore, 54000") so it is
 * only used as locality when no structured city is configured.
 */
function resolveAddress(orgAddress: unknown, line1: string, line2: string): StructuredDataStore["address"] {
	// Store address line 1 is the admin-editable source of truth (NAP consistency);
	// a legacy `seo.organization.address.street` only fills in when it is blank.
	const baseStreet = line1.trim() || field(orgAddress, "street");
	if (!baseStreet) return undefined;
	const city = field(orgAddress, "city");
	// Without a structured city, keep line 2 in the street so no part of the configured address is lost.
	const street = !city && line2.trim() ? `${baseStreet}, ${line2.trim()}` : baseStreet;
	return {
		street,
		locality: city || undefined,
		region: field(orgAddress, "region") || undefined,
		postalCode: field(orgAddress, "postalCode") || undefined,
		country: field(orgAddress, "country") || STORE_COUNTRY,
	};
}

export const getSiteIdentity = cache(async (): Promise<StructuredDataStore> => {
	const [store, map] = await Promise.all([getStoreSettingsCached(), getSeoIdentityMap()]);
	const siteUrl = resolvePublicSiteUrl(store.publicSiteUrl);
	const businessType = str(map.get("seo.organization.businessType"));
	const socials = [store.socialFacebook, store.socialInstagram, store.socialTiktok, store.socialYoutube, store.googleBusinessProfileUrl]
		.map((url) => url?.trim() ?? "")
		.filter((url) => /^https?:\/\//i.test(url));
	// Admin-editable social links win; the legacy `seo.organization.sameAs` list only when none are set.
	const sameAs = socials.length > 0 ? socials : parseUrlList(map.get("seo.organization.sameAs"));
	const logoUrl = store.brandLogoLight.trim() || store.brandLogoDark.trim() || storedImageDetail(map.get("store.logo")) || storedImageDetail(map.get("seo.ogImageDefault"));
	const name = str(map.get("seo.storeName")) || store.siteName.trim();
	return {
		siteUrl,
		name,
		legalName: str(map.get("seo.organization.legalName")) || undefined,
		description: str(map.get("seo.defaultDescription")) || store.siteTagline.trim() || undefined,
		logoUrl: logoUrl || undefined,
		imageUrl: storedImageDetail(map.get("seo.ogImageDefault")) || undefined,
		// Same phone / email the storefront footer and llms.txt show — one NAP everywhere.
		telephone: store.supportPhone.trim() || str(map.get("seo.organization.contactPhone")) || store.whatsappNumber.trim() || undefined,
		email: store.supportEmail.trim() || str(map.get("seo.organization.contactEmail")) || undefined,
		sameAs,
		openingHours: store.storeHours?.trim() || undefined,
		address: resolveAddress(map.get("seo.organization.address"), store.storeAddressLine1 ?? "", store.storeAddressLine2 ?? ""),
		geo: parseGeo(map.get("seo.organization.geo")),
		mapUrl: /^https?:\/\//i.test(store.socialGoogleMaps?.trim() ?? "") ? store.socialGoogleMaps.trim() : undefined,
		priceRange: str(map.get("seo.organization.priceRange")).slice(0, 100) || undefined,
		businessType: (LOCAL_BUSINESS_TYPES as readonly string[]).includes(businessType) ? (businessType as LocalBusinessType) : "MobilePhoneStore",
		moneybackDays: store.moneybackDays,
		currency: STORE_CURRENCY,
		country: STORE_COUNTRY,
		language: STORE_LOCALE,
	};
});

export interface CrawlPolicySettings {
	/** Admin disallow list, or null when unset (callers apply their defaults). */
	disallow: string[] | null;
	blockAiTraining: boolean;
}

export async function getCrawlPolicySettings(): Promise<CrawlPolicySettings> {
	const map = await getSeoIdentityMap();
	const raw = map.get("seo.robotsDisallow");
	return {
		disallow: Array.isArray(raw) ? raw.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim()) : null,
		blockAiTraining: map.get("seo.aiTrainingCrawlers") === "block",
	};
}
