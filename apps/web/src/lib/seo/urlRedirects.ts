/**
 * Old-URL resolution for 404 candidates, so renamed or retired catalog URLs
 * keep their links and rankings instead of turning into (soft) 404s:
 *
 *   - Product slug renamed  → 308 to the current PDP (`Product.previousSlugs`).
 *   - Product archived / deactivated (or its brand hidden) → 308 to its
 *     category listing (a still-relevant page, not a soft 404).
 *   - Category slug renamed → 308 to the current category (`Category.previousSlugs`).
 *   - Uppercase URL          → 308 to the lowercase canonical.
 *
 * Only called on the miss path (the live slug lookup already failed), and
 * cached per slug cross-request (`catalog` tag).
 */

import { unstable_cache } from "next/cache";
import { cache } from "react";

import { Category as CategoryModel, connectDB, Product as ProductModel } from "@store/db";

import { CACHE_TAGS, STOREFRONT_CACHE_TAG, STOREFRONT_CACHE_TTL_SECONDS } from "@/lib/core/cached";
import { applyCatalogVisibility, PUBLIC_PRODUCT_FILTER, resolveCatalogVisibility } from "@/lib/core/catalogFilters";

const CATALOG_OPTS = { revalidate: STOREFRONT_CACHE_TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG, CACHE_TAGS.catalog] };

export type ProductRedirect = { kind: "product"; categorySlug: string; slug: string } | { kind: "category"; categorySlug: string };

const loadProductRedirect = unstable_cache(
	async (rawSlug: string): Promise<ProductRedirect | null> => {
		const slug = rawSlug.toLowerCase();
		await connectDB();
		const visibility = await resolveCatalogVisibility();

		// 1. A live product that used this slug before (or differs only by case).
		const liveFilter: Record<string, unknown> = { ...PUBLIC_PRODUCT_FILTER, $or: [{ slug }, { previousSlugs: slug }] };
		applyCatalogVisibility(liveFilter, visibility);
		const live = await ProductModel.findOne(liveFilter).select({ slug: 1, categorySlug: 1 }).lean<{ slug: string; categorySlug: string } | null>();
		if (live) {
			return { kind: "product", categorySlug: live.categorySlug, slug: live.slug };
		}

		// 2. A product that existed under this slug but is no longer public → its category.
		const retired = await ProductModel.findOne({ $or: [{ slug }, { previousSlugs: slug }] })
			.select({ categorySlug: 1 })
			.lean<{ categorySlug: string } | null>();
		if (retired) {
			const category = await CategoryModel.findOne({ slug: retired.categorySlug, isActive: true }).select({ slug: 1 }).lean<{ slug: string } | null>();
			if (category) {
				return { kind: "category", categorySlug: category.slug };
			}
		}
		return null;
	},
	["storefront-product-redirect-v1"],
	CATALOG_OPTS,
);

/** Where an unknown PDP slug should permanently redirect, or null for a real 404. */
export const resolveProductRedirect = cache(async (slug: string): Promise<ProductRedirect | null> => {
	if (!/^[a-zA-Z0-9-]{1,120}$/.test(slug)) {
		return null;
	}
	try {
		return await loadProductRedirect(slug);
	} catch {
		return null;
	}
});

const loadCategoryRedirect = unstable_cache(
	async (rawSlug: string): Promise<string | null> => {
		const slug = rawSlug.toLowerCase();
		await connectDB();
		const category = await CategoryModel.findOne({ isActive: true, $or: [{ slug }, { previousSlugs: slug }] })
			.select({ slug: 1 })
			.lean<{ slug: string } | null>();
		return category && category.slug !== rawSlug ? category.slug : null;
	},
	["storefront-category-redirect-v1"],
	CATALOG_OPTS,
);

/** Current slug for a renamed / mis-cased category segment, or null. */
export const resolveCategoryRedirect = cache(async (slug: string): Promise<string | null> => {
	if (!/^[a-zA-Z0-9-]{1,64}$/.test(slug)) {
		return null;
	}
	try {
		return await loadCategoryRedirect(slug);
	} catch {
		return null;
	}
});

/** `?a=1&b=2` from a Next `searchParams` record (`""` when empty) — preserves variant params across redirects. */
export function toQueryString(search: Record<string, string | string[] | undefined>): string {
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(search)) {
		for (const entry of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
			query.append(key, entry);
		}
	}
	const text = query.toString();
	return text ? `?${text}` : "";
}
