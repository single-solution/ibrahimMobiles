/**
 * Resolve the full SEO picture for a category listing request — title,
 * description, canonical, robots, visible H1 + intro and breadcrumbs — from
 * its URL shape (see `classifyListingSurface`):
 *
 *   category / brand / grade / brand+grade   → self-canonical; `index` when
 *                                              the surface is eligible
 *   + `page=N` (N ≥ 2)                        → self-canonical incl. `page`,
 *                                              unique " — Page N" title
 *   anything else (sort, price, stock, q, attr.*, multi-value)
 *                                            → `noindex,follow`, canonical →
 *                                              the category base
 *
 * Shared by `generateMetadata` and the page body (React `cache()` dedupes).
 */

import { unstable_cache } from "next/cache";
import { cache } from "react";

import { aggregateFacetSurfaceStats } from "@store/db";
import {
	buildBrandSurfaceCopy,
	buildGradeSurfaceCopy,
	buildListingCanonicalPath,
	classifyListingSurface,
	passesFacetSurfaceEligibility,
	withPageInDescription,
	withPageInTitle,
	type FacetSurfaceStats,
	type ListingSurface,
	type ListingSurfaceKind,
} from "@store/shared";

import { parseFiltersFromSearchParams, type CategoryMeta } from "@/lib/core";
import { CACHE_TAGS, getBrandBySlugCached, getGradesCached, STOREFRONT_CACHE_TAG, STOREFRONT_CACHE_TTL_SECONDS } from "@/lib/core/cached";
import { composeCategorySeo } from "@/lib/seo/composeSeoMeta";
import { resolveIntentSurfacePage } from "@/lib/seo/resolveIntentSurfacePage";
import { getSeoSettings } from "@/lib/seo/seoSettings";

export type RawSearchParams = Record<string, string | string[] | undefined>;

export interface ListingCrumb {
	name: string;
	/** Site-relative path. */
	path: string;
}

export interface ResolvedListingSeo {
	surface: ListingSurface;
	kind: ListingSurfaceKind;
	title: string;
	description: string;
	/** Absolute canonical URL. */
	canonical: string;
	robots: string;
	indexable: boolean;
	/** Visible `<h1>`. */
	headline: string;
	/** Visible intro paragraph under the H1 (may be empty for the plain category — its content block renders instead). */
	intro: string;
	/** Trail after "Home" (category first). */
	crumbs: ListingCrumb[];
	/** Brand / grade labels when the surface has them (for internal links / alt text). */
	brandName?: string;
	gradeLabel?: string;
}

const loadFacetStats = unstable_cache(
	async (categorySlug: string, brandSlug: string, gradeSlug: string): Promise<FacetSurfaceStats> =>
		aggregateFacetSurfaceStats({ categorySlug, brandSlug: brandSlug || undefined, gradeSlug: gradeSlug || undefined }),
	["storefront-facet-surface-stats-v1"],
	{ revalidate: STOREFRONT_CACHE_TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG, CACHE_TAGS.catalog] },
);

async function facetStats(categorySlug: string, brandSlug?: string, gradeSlug?: string): Promise<FacetSurfaceStats | null> {
	try {
		return await loadFacetStats(categorySlug, brandSlug ?? "", gradeSlug ?? "");
	} catch {
		return null;
	}
}

function robotsFor(indexable: boolean, staffNoindex = false): string {
	return indexable && !staffNoindex ? "index,follow" : "noindex,follow";
}

export const resolveListingSeo = cache(async function resolveListingSeo(meta: CategoryMeta, rawSearchParams: RawSearchParams): Promise<ResolvedListingSeo> {
	const settings = await getSeoSettings();
	const storeName = settings.seoStoreName.trim() || settings.siteName;
	const surface = classifyListingSurface(rawSearchParams, meta.slug);
	const categoryPath = `/${meta.slug}`;
	const categoryCrumb: ListingCrumb = { name: meta.label, path: categoryPath };
	const absolute = (path: string) => `${settings.siteUrl}${path}`;

	const category = composeCategorySeo({ category: { slug: meta.slug, label: meta.label, description: meta.description }, settings, seo: meta.seo });
	const categoryNoindex = meta.seo?.noindex === true;

	const finish = (base: Omit<ResolvedListingSeo, "surface" | "kind" | "canonical"> & { canonicalPath: string; canonicalOverride?: string }): ResolvedListingSeo => {
		const { canonicalPath, canonicalOverride, ...rest } = base;
		return {
			...rest,
			surface,
			kind: surface.kind,
			title: withPageInTitle(base.title, surface.page),
			description: withPageInDescription(base.description, surface.page),
			canonical: canonicalOverride ?? absolute(canonicalPath),
		};
	};

	if (surface.kind === "category") {
		return finish({
			title: category.title,
			description: category.description,
			canonicalPath: buildListingCanonicalPath(surface),
			// Staff canonical override only applies to the unpaginated landing.
			canonicalOverride: surface.page > 1 ? undefined : category.canonical,
			robots: category.robots,
			indexable: !categoryNoindex,
			headline: meta.label,
			intro: meta.content?.summary?.trim() || meta.description,
			crumbs: [categoryCrumb],
		});
	}

	if (surface.kind === "brandGrade") {
		const brandGradeParams = { brand: surface.brandSlug, grade: surface.gradeSlug };
		const [intent, brand] = await Promise.all([
			resolveIntentSurfacePage({
				category: meta,
				filters: parseFiltersFromSearchParams(brandGradeParams, { categorySlug: meta.slug }),
				rawSearchParams: brandGradeParams,
				seoSettings: settings,
			}),
			getBrandBySlugCached(surface.brandSlug!, meta.slug),
		]);
		if (intent && brand) {
			const indexable = intent.isIndexable && !categoryNoindex;
			return finish({
				title: intent.title,
				description: intent.description,
				canonicalPath: buildListingCanonicalPath(surface),
				robots: robotsFor(indexable),
				indexable,
				headline: intent.headline,
				intro: intent.intro,
				crumbs: [
					categoryCrumb,
					{ name: brand.name, path: buildListingCanonicalPath({ categorySlug: meta.slug, brandSlug: surface.brandSlug }) },
					{ name: intent.headline, path: buildListingCanonicalPath({ ...surface, page: 1 }) },
				],
				brandName: brand.name,
			});
		}
	}

	if (surface.kind === "brand") {
		const [brand, stats] = await Promise.all([getBrandBySlugCached(surface.brandSlug!, meta.slug), facetStats(meta.slug, surface.brandSlug)]);
		if (brand) {
			const copy = buildBrandSurfaceCopy({ brandName: brand.name, categoryLabel: meta.label, storeName, stats: stats ?? { productCount: 0, inStockVariantCount: 0 } });
			const indexable = passesFacetSurfaceEligibility(stats) && !categoryNoindex;
			return finish({
				title: copy.title,
				description: copy.description,
				canonicalPath: buildListingCanonicalPath(surface),
				robots: robotsFor(indexable),
				indexable,
				headline: copy.headline,
				intro: copy.intro,
				crumbs: [categoryCrumb, { name: brand.name, path: buildListingCanonicalPath({ ...surface, page: 1 }) }],
				brandName: brand.name,
			});
		}
	}

	if (surface.kind === "grade") {
		const [grades, stats] = await Promise.all([getGradesCached(), facetStats(meta.slug, undefined, surface.gradeSlug)]);
		const grade = grades.find((row) => row.categorySlug === meta.slug && row.slug === surface.gradeSlug);
		if (grade) {
			const copy = buildGradeSurfaceCopy({
				gradeLabel: grade.label,
				gradeNotes: grade.notes,
				categoryLabel: meta.label,
				storeName,
				stats: stats ?? { productCount: 0, inStockVariantCount: 0 },
			});
			const indexable = passesFacetSurfaceEligibility(stats) && !categoryNoindex;
			return finish({
				title: copy.title,
				description: copy.description,
				canonicalPath: buildListingCanonicalPath(surface),
				robots: robotsFor(indexable),
				indexable,
				headline: copy.headline,
				intro: copy.intro,
				crumbs: [categoryCrumb, { name: copy.headline, path: buildListingCanonicalPath({ ...surface, page: 1 }) }],
				gradeLabel: grade.label,
			});
		}
	}

	// Filtered / unknown brand or grade: keep the category copy, never index,
	// consolidate signals on the category landing.
	return {
		surface,
		kind: "filtered",
		title: category.title,
		description: category.description,
		canonical: absolute(categoryPath),
		robots: "noindex,follow",
		indexable: false,
		headline: meta.label,
		intro: "",
		crumbs: [categoryCrumb],
	};
});
