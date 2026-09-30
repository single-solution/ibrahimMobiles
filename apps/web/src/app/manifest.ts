import type { MetadataRoute } from "next";

import { STORE_SETTING_DEFAULTS } from "@store/shared";

import { getStoreSettingsCached } from "@/lib/core/cached";

/**
 * Web app manifest. Name/tagline come from store settings; colours mirror
 * `--color-canvas` (#f8fbf8) and `--color-ink-900` (#00272c) in globals.css.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
	let name = STORE_SETTING_DEFAULTS.siteName;
	let description: string | undefined;
	try {
		const settings = await getStoreSettingsCached();
		name = settings.siteName.trim() || name;
		description = settings.siteTagline.trim() || undefined;
	} catch {
		// Settings read failed — fall back to the default store name.
	}
	return {
		name,
		short_name: name.length > 12 ? name.split(/\s+/)[0] || name : name,
		description,
		start_url: "/",
		scope: "/",
		display: "standalone",
		background_color: "#f8fbf8",
		theme_color: "#f8fbf8",
		icons: [
			{ src: "/icon.svg", type: "image/svg+xml", sizes: "any", purpose: "any" },
			{ src: "/apple-icon", type: "image/png", sizes: "180x180" },
		],
	};
}
