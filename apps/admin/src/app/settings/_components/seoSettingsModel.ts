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
}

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
};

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
