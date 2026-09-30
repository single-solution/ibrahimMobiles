import { STORE_SETTING_GROUPS, type StoreSettings } from "@store/shared";

import type { GalleryImage } from "@/components/shared/uploads/imageStaging";

export interface AdminSettingRow {
	key: string;
	value: unknown;
}

export interface SettingsListResponse {
	items: AdminSettingRow[];
}

export interface SeoGlobalDraft {
	seoStoreName: string;
	titleTemplate: string;
	defaultDescription: string;
	ogImageDefault: GalleryImage | null;
	googleSiteVerification: string;
	bingSiteVerification: string;
	yandexSiteVerification: string;
	facebookDomainVerification: string;
	robotsDisallow: string;
	/** `block` disallows model-training crawlers (GPTBot, Google-Extended, CCBot, …); AI *search* bots stay allowed. */
	aiTrainingCrawlers: "allow" | "block";
	/** Structured address for LocalBusiness JSON-LD (street comes from the store address line 1). */
	orgCity: string;
	orgRegion: string;
	orgPostalCode: string;
	orgLatitude: string;
	orgLongitude: string;
	businessType: string;
	priceRange: string;
}

export const LOCAL_BUSINESS_TYPE_OPTIONS = [
	{ value: "MobilePhoneStore", label: "Mobile phone store" },
	{ value: "ElectronicsStore", label: "Electronics store" },
	{ value: "Store", label: "Store (generic)" },
] as const;

export const SEO_DEFAULTS: SeoGlobalDraft = {
	seoStoreName: "",
	titleTemplate: "{title} | {storeName}",
	defaultDescription: "",
	ogImageDefault: null,
	googleSiteVerification: "",
	bingSiteVerification: "",
	yandexSiteVerification: "",
	facebookDomainVerification: "",
	robotsDisallow: "/admin\n/account\n/checkout\n/cart",
	aiTrainingCrawlers: "allow",
	orgCity: "",
	orgRegion: "",
	orgPostalCode: "",
	orgLatitude: "",
	orgLongitude: "",
	businessType: "MobilePhoneStore",
	priceRange: "",
};

function objectField(value: unknown, key: string): string {
	if (!value || typeof value !== "object") return "";
	const raw = (value as Record<string, unknown>)[key];
	return typeof raw === "string" ? raw : typeof raw === "number" && Number.isFinite(raw) ? String(raw) : "";
}

/** Read the local-SEO keys (`seo.organization.*`, `seo.aiTrainingCrawlers`) into draft fields. */
export function parseLocalSeoDraft(
	map: Map<string, unknown>,
): Pick<SeoGlobalDraft, "aiTrainingCrawlers" | "orgCity" | "orgRegion" | "orgPostalCode" | "orgLatitude" | "orgLongitude" | "businessType" | "priceRange"> {
	const address = map.get("seo.organization.address");
	const geo = map.get("seo.organization.geo");
	const businessType = asString(map.get("seo.organization.businessType"));
	return {
		aiTrainingCrawlers: map.get("seo.aiTrainingCrawlers") === "block" ? "block" : "allow",
		orgCity: objectField(address, "city"),
		orgRegion: objectField(address, "region"),
		orgPostalCode: objectField(address, "postalCode"),
		orgLatitude: objectField(geo, "latitude"),
		orgLongitude: objectField(geo, "longitude"),
		businessType: LOCAL_BUSINESS_TYPE_OPTIONS.some((option) => option.value === businessType) ? businessType : SEO_DEFAULTS.businessType,
		priceRange: asString(map.get("seo.organization.priceRange")),
	};
}

/** Parsed coordinates, or null when blank / out of range (never store a guessed pin). */
export function parseGeoDraft(latitude: string, longitude: string): { latitude: number; longitude: number } | null {
	if (!latitude.trim() || !longitude.trim()) return null;
	const lat = Number(latitude);
	const lng = Number(longitude);
	if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
	return { latitude: lat, longitude: lng };
}

export function asString(value: unknown, fallback = ""): string {
	return typeof value === "string" ? value : fallback;
}

export function parseRobotsDisallow(value: unknown): string {
	if (Array.isArray(value)) {
		return value.filter((x): x is string => typeof x === "string").join("\n");
	}
	return SEO_DEFAULTS.robotsDisallow;
}

export const STORE_FIELDS_TO_SAVE: ReadonlyArray<keyof StoreSettings> = [
	...STORE_SETTING_GROUPS.urls,
	...STORE_SETTING_GROUPS.branding,
	...STORE_SETTING_GROUPS.contact,
	...STORE_SETTING_GROUPS.address,
	...STORE_SETTING_GROUPS.social,
	...STORE_SETTING_GROUPS.marketing,
];

export type SetStoreField = <K extends keyof StoreSettings>(field: K, value: StoreSettings[K]) => void;
export type SetSeoField = <K extends keyof SeoGlobalDraft>(field: K, value: SeoGlobalDraft[K]) => void;
