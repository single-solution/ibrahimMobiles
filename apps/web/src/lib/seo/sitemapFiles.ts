/**
 * Sitemap index + typed child sitemaps:
 *
 *   /sitemap.xml                    index (robots.txt points here)
 *   /sitemaps/static.xml            marketing pages + published policy pages
 *   /sitemaps/categories.xml        active category landings
 *   /sitemaps/surfaces.xml          eligible brand / grade / brand+grade listings
 *   /sitemaps/products-{n}.xml      PDPs with image entries, 10k per file
 *
 * Only canonical, indexable, 200 URLs: no redirects (`/` is a redirect),
 * no filtered / paginated / variant URLs, no staff-noindexed pages.
 */

import { buildListingCanonicalPath, latestDate, logger, policyPath, type SitemapIndexEntry, type SitemapUrlEntry } from "@store/shared";

import { getStorefrontBaseUrl } from "@/lib/core/baseUrl";
import { getCategoriesCached, getGradesCached } from "@/lib/core/cached";
import { listPublishedPolicies } from "@/lib/policies/policyContent";
import { getIndexableListingSurfaces, getLatestProductUpdateByCategory, getSitemapProductChunk, getSitemapProductCount, SITEMAP_PRODUCTS_PER_FILE } from "@/lib/seo/sitemapData";

const STATIC_PATHS = ["/deals", "/about"] as const;

export type SitemapFileName = "static" | "categories" | "surfaces" | `products-${number}`;

async function indexableCategories() {
	const categories = await getCategoriesCached();
	return categories.filter((category) => category.isActive && category.seo?.noindex !== true);
}

export function parseSitemapFileName(raw: string): SitemapFileName | null {
	const name = raw.replace(/\.xml$/, "");
	if (name === "static" || name === "categories" || name === "surfaces") return name;
	const match = /^products-(\d{1,4})$/.exec(name);
	return match && Number(match[1]) >= 1 ? (name as SitemapFileName) : null;
}

export async function sitemapEntriesFor(file: SitemapFileName): Promise<SitemapUrlEntry[] | null> {
	const base = await getStorefrontBaseUrl();
	if (file === "static") {
		// No reliable modification date → omit lastmod rather than claim "now".
		// Policy pages only when their document has content (empty ones 404).
		const policies = await listPublishedPolicies().catch(() => []);
		return [...STATIC_PATHS, ...policies.map((doc) => policyPath(doc.slug))].map((path) => ({ loc: `${base}${path}` }));
	}
	if (file === "categories") {
		const [categories, lastmod] = await Promise.all([indexableCategories(), getLatestProductUpdateByCategory()]);
		return categories.map((category) => ({ loc: `${base}/${category.slug}`, lastModified: lastmod[category.slug] }));
	}
	if (file === "surfaces") {
		const [categories, surfaces, grades, lastmod] = await Promise.all([
			indexableCategories(),
			getIndexableListingSurfaces(),
			getGradesCached(),
			getLatestProductUpdateByCategory(),
		]);
		const activeCategories = new Set(categories.map((category) => category.slug));
		const activeGrades = new Set(grades.map((grade) => `${grade.categorySlug}:${grade.slug}`));
		return surfaces
			.filter((surface) => activeCategories.has(surface.categorySlug) && (!surface.gradeSlug || activeGrades.has(`${surface.categorySlug}:${surface.gradeSlug}`)))
			.map((surface) => ({
				loc: `${base}${buildListingCanonicalPath({ categorySlug: surface.categorySlug, brandSlug: surface.brandSlug, gradeSlug: surface.gradeSlug, page: 1 })}`,
				lastModified: surface.lastModified ?? lastmod[surface.categorySlug],
			}));
	}
	const chunk = Number(file.slice("products-".length)) - 1;
	const [rows, categories] = await Promise.all([getSitemapProductChunk(chunk), indexableCategories()]);
	if (rows.length === 0 && chunk > 0) {
		return null;
	}
	const activeCategories = new Set(categories.map((category) => category.slug));
	return rows
		.filter((row) => activeCategories.has(row.categorySlug))
		.map((row) => ({
			loc: `${base}/${row.categorySlug}/${row.slug}`,
			lastModified: row.updatedAt,
			images: row.images.map((loc) => ({ loc })),
		}));
}

/** Index entries; each child's `lastmod` is the newest `lastmod` inside it. */
export async function sitemapIndexEntries(): Promise<SitemapIndexEntry[]> {
	const base = await getStorefrontBaseUrl();
	const files: SitemapFileName[] = ["static", "categories", "surfaces"];
	try {
		const productCount = await getSitemapProductCount();
		const productFiles = Math.max(1, Math.ceil(productCount / SITEMAP_PRODUCTS_PER_FILE));
		for (let index = 1; index <= productFiles; index += 1) {
			files.push(`products-${index}`);
		}
	} catch (error) {
		// Build without Mongo: still list the first product file; it fills on first runtime revalidation.
		logger.error({ error }, "sitemap: product count failed");
		files.push("products-1");
	}
	const lastmods = await Promise.all(
		files.map(async (file) => {
			if (file === "static") return undefined;
			try {
				const entries = await sitemapEntriesFor(file);
				return latestDate((entries ?? []).map((entry) => entry.lastModified));
			} catch {
				return undefined;
			}
		}),
	);
	return files.map((file, index) => ({ loc: `${base}/sitemaps/${file}.xml`, lastModified: lastmods[index] }));
}
