/** Shared input shapes + tiny helpers for the JSON-LD generators. */

export interface SeoSettings {
	siteName: string;
	siteTagline: string;
	siteUrl: string;
}

export interface CategoryRef {
	slug: string;
	label: string;
}

export interface BrandRef {
	slug: string;
	name: string;
}

export function humanizeSlug(slug: string): string {
	return slug
		.split("-")
		.filter(Boolean)
		.map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
		.join(" ");
}
