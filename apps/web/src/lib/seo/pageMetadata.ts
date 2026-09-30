/**
 * One place that turns resolved SEO copy into a complete Next `Metadata`
 * object. Next merges metadata *shallowly* per top-level key, so a page that
 * sets `openGraph` without `siteName` / `locale` / `images` silently drops
 * the layout's values — this helper always emits the full set.
 */

import type { Metadata } from "next";

import { openGraphLocale } from "@store/shared";

import type { SeoSettings } from "@/lib/seo/composeSeoMeta";

export interface PageMetadataInput {
	/** Final `<title>` (already carries the store name — emitted as `absolute`). */
	title: string;
	description: string;
	/** Absolute canonical URL. */
	canonical: string;
	/** `"index,follow"`, `"noindex,follow"`, … */
	robots?: string;
	settings: SeoSettings;
	ogImage?: { url: string; width?: number; height?: number; alt?: string } | string | null;
	ogType?: "website" | "article";
	/** Title in `og:title` / `twitter:title` when it should differ (e.g. without the store suffix). */
	socialTitle?: string;
}

function parseRobots(robots: string | undefined): Metadata["robots"] {
	if (!robots) return undefined;
	const tokens = robots.split(",").map((token) => token.trim().toLowerCase());
	const index = !tokens.includes("noindex");
	const follow = !tokens.includes("nofollow");
	return {
		index,
		follow,
		googleBot: { index, follow, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
	};
}

export function buildPageMetadata(input: PageMetadataInput): Metadata {
	const { settings } = input;
	const storeName = settings.seoStoreName.trim() || settings.siteName;
	const rawImage = input.ogImage ?? (settings.defaultOgImageUrl || null);
	const image = typeof rawImage === "string" ? (rawImage ? { url: rawImage } : null) : rawImage;
	const socialTitle = input.socialTitle ?? input.title;
	return {
		title: { absolute: input.title },
		description: input.description,
		alternates: { canonical: input.canonical },
		robots: parseRobots(input.robots),
		openGraph: {
			type: input.ogType ?? "website",
			siteName: storeName,
			locale: openGraphLocale(),
			url: input.canonical,
			title: socialTitle,
			description: input.description,
			images: image ? [image] : undefined,
		},
		twitter: {
			card: image ? "summary_large_image" : "summary",
			title: socialTitle,
			description: input.description,
			images: image ? [image.url] : undefined,
		},
	};
}
