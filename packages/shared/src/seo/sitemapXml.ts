/**
 * Sitemap XML serializers (sitemaps.org 0.9 + Google image extension).
 *
 * Split by type behind one sitemap index (`/sitemap.xml`) so each child
 * stays far below the 50,000-URL / 50 MB limits and Search Console reports
 * coverage per type.
 */

export interface SitemapImage {
	loc: string;
	title?: string;
}

export interface SitemapUrlEntry {
	loc: string;
	lastModified?: Date | string;
	changeFrequency?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
	priority?: number;
	images?: SitemapImage[];
}

export interface SitemapIndexEntry {
	loc: string;
	lastModified?: Date | string;
}

/** Protocol cap per file; we chunk products well below it. */
export const SITEMAP_MAX_URLS = 50_000;
/** Google processes at most 1,000 images per URL; we only list a gallery. */
const MAX_IMAGES_PER_URL = 20;

function escapeXml(value: string): string {
	return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** W3C datetime; invalid / missing → undefined (omit rather than lie). */
export function toSitemapDate(value: Date | string | undefined | null): string | undefined {
	if (!value) return undefined;
	const date = value instanceof Date ? value : new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function serializeSitemapUrlset(entries: ReadonlyArray<SitemapUrlEntry>): string {
	const hasImages = entries.some((entry) => (entry.images?.length ?? 0) > 0);
	const body = entries
		.map((entry) => {
			const lines = [`    <loc>${escapeXml(entry.loc)}</loc>`];
			const lastmod = toSitemapDate(entry.lastModified);
			if (lastmod) lines.push(`    <lastmod>${lastmod}</lastmod>`);
			if (entry.changeFrequency) lines.push(`    <changefreq>${entry.changeFrequency}</changefreq>`);
			if (typeof entry.priority === "number") lines.push(`    <priority>${Math.min(1, Math.max(0, entry.priority)).toFixed(1)}</priority>`);
			for (const image of (entry.images ?? []).slice(0, MAX_IMAGES_PER_URL)) {
				lines.push(`    <image:image>\n      <image:loc>${escapeXml(image.loc)}</image:loc>\n    </image:image>`);
			}
			return `  <url>\n${lines.join("\n")}\n  </url>`;
		})
		.join("\n");
	const imageNs = hasImages ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : "";
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${imageNs}>\n${body}${body ? "\n" : ""}</urlset>\n`;
}

export function serializeSitemapIndex(entries: ReadonlyArray<SitemapIndexEntry>): string {
	const body = entries
		.map((entry) => {
			const lastmod = toSitemapDate(entry.lastModified);
			return `  <sitemap>\n    <loc>${escapeXml(entry.loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ""}\n  </sitemap>`;
		})
		.join("\n");
	return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}${body ? "\n" : ""}</sitemapindex>\n`;
}

/** Newest valid date of a list (for index `lastmod`). */
export function latestDate(values: ReadonlyArray<Date | string | undefined | null>): Date | undefined {
	let latest: Date | undefined;
	for (const value of values) {
		const iso = toSitemapDate(value);
		if (!iso) continue;
		const date = new Date(iso);
		if (!latest || date > latest) latest = date;
	}
	return latest;
}
