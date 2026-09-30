/**
 * Data behind the sitemap index and the listing "shop by" internal links.
 * Every loader returns only canonical, indexable, 200 URLs' inputs:
 * public + visible products without staff `noindex` or a foreign canonical,
 * active categories, and eligible brand / grade / brand+grade surfaces.
 *
 * Cached cross-request under the `catalog` tag (admin mutations bust it).
 */

import { unstable_cache } from "next/cache";
import { cache } from "react";

import { connectDB, listEligibleFacetSurfaces, listEligibleIntentSurfaceCombos, Product as ProductModel } from "@store/db";

import { CACHE_TAGS, STOREFRONT_CACHE_TAG, STOREFRONT_CACHE_TTL_SECONDS } from "@/lib/core/cached";
import { applyCatalogVisibility, PUBLIC_PRODUCT_FILTER, resolveCatalogVisibility } from "@/lib/core/catalogFilters";

const CATALOG_OPTS = { revalidate: STOREFRONT_CACHE_TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG, CACHE_TAGS.catalog] };

/** URLs per product sitemap file — far below the 50k protocol cap, keeps each file small with image entries. */
export const SITEMAP_PRODUCTS_PER_FILE = 10_000;

export interface SitemapProductRow {
	slug: string;
	categorySlug: string;
	updatedAt?: string;
	images: string[];
}

interface ProductSitemapLean {
	slug: string;
	categorySlug: string;
	updatedAt?: Date;
	images?: Array<{ variants?: { detail?: string; full?: string } }>;
}

async function indexableProductFilter(): Promise<Record<string, unknown>> {
	const filter: Record<string, unknown> = {
		...PUBLIC_PRODUCT_FILTER,
		"seo.noindex": { $ne: true },
		// A staff canonical pointing elsewhere means this URL isn't the canonical one.
		$or: [{ "seo.canonicalUrl": { $exists: false } }, { "seo.canonicalUrl": null }, { "seo.canonicalUrl": "" }],
	};
	applyCatalogVisibility(filter, await resolveCatalogVisibility());
	return filter;
}

const loadSitemapProductCount = unstable_cache(
	async (): Promise<number> => {
		await connectDB();
		return ProductModel.countDocuments(await indexableProductFilter());
	},
	["storefront-sitemap-product-count-v1"],
	CATALOG_OPTS,
);

export async function getSitemapProductCount(): Promise<number> {
	return loadSitemapProductCount();
}

const loadSitemapProductChunk = unstable_cache(
	async (chunk: number): Promise<SitemapProductRow[]> => {
		await connectDB();
		const docs = await ProductModel.find(await indexableProductFilter())
			.select({ slug: 1, categorySlug: 1, updatedAt: 1, "images.variants.detail": 1, "images.variants.full": 1 })
			// `_id` order is stable across generations, so a URL never hops between files.
			.sort({ _id: 1 })
			.skip(chunk * SITEMAP_PRODUCTS_PER_FILE)
			.limit(SITEMAP_PRODUCTS_PER_FILE)
			.lean<ProductSitemapLean[]>();
		return docs.map((doc) => ({
			slug: doc.slug,
			categorySlug: doc.categorySlug,
			updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
			images: (doc.images ?? []).map((image) => image?.variants?.detail || image?.variants?.full || "").filter((url): url is string => /^https?:\/\//i.test(url)),
		}));
	},
	["storefront-sitemap-product-chunk-v1"],
	CATALOG_OPTS,
);

export function getSitemapProductChunk(chunk: number): Promise<SitemapProductRow[]> {
	return loadSitemapProductChunk(chunk);
}

/** Newest product `updatedAt` per category (listing `lastmod`). */
const loadLatestProductUpdateByCategory = unstable_cache(
	async (): Promise<Record<string, string>> => {
		await connectDB();
		const rows = await ProductModel.aggregate<{ _id: string; updatedAt: Date }>([
			{ $match: await indexableProductFilter() },
			{ $group: { _id: "$categorySlug", updatedAt: { $max: "$updatedAt" } } },
		]);
		return Object.fromEntries(rows.filter((row) => row.updatedAt).map((row) => [row._id, new Date(row.updatedAt).toISOString()]));
	},
	["storefront-sitemap-category-lastmod-v1"],
	CATALOG_OPTS,
);

export function getLatestProductUpdateByCategory(): Promise<Record<string, string>> {
	return loadLatestProductUpdateByCategory();
}

export interface IndexableListingSurface {
	kind: "brand" | "grade" | "brandGrade";
	categorySlug: string;
	brandSlug?: string;
	gradeSlug?: string;
	productCount: number;
	inStockVariantCount: number;
	lastModified?: string;
}

const loadIndexableListingSurfaces = unstable_cache(
	async (): Promise<IndexableListingSurface[]> => {
		const [facets, combos] = await Promise.all([listEligibleFacetSurfaces(), listEligibleIntentSurfaceCombos()]);
		return [
			...facets.map((row) => ({
				kind: row.kind,
				categorySlug: row.categorySlug,
				brandSlug: row.brandSlug,
				gradeSlug: row.gradeSlug,
				productCount: row.productCount,
				inStockVariantCount: row.inStockVariantCount,
				lastModified: row.lastModified ? new Date(row.lastModified).toISOString() : undefined,
			})),
			...combos.map((row) => ({
				kind: "brandGrade" as const,
				categorySlug: row.categorySlug,
				brandSlug: row.brandSlug,
				gradeSlug: row.gradeSlug,
				productCount: row.productCount,
				inStockVariantCount: row.inStockVariantCount,
			})),
		];
	},
	["storefront-indexable-listing-surfaces-v1"],
	CATALOG_OPTS,
);

/** Eligible brand / grade / brand+grade surfaces (sitemap + internal links). Empty on DB failure. */
export const getIndexableListingSurfaces = cache(async (): Promise<IndexableListingSurface[]> => {
	try {
		return await loadIndexableListingSurfaces();
	} catch {
		return [];
	}
});
