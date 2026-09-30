/**
 * Product visibility + filter/sort builders shared by every storefront
 * product query (listing, search, facets, order placement).
 */

import { unstable_cache } from "next/cache";

import { Brand as BrandModel, Category as CategoryModel, connectDB } from "@store/db";
import { escapeRegex, logger, type Product } from "@store/shared";

// Public visibility filter — re-used by every product query so a draft / off
// product can't slip through.
//
// `variants.0` requires the array to have at least one entry (Mongo treats
// `0` as the first array index). This drops "shell" products that an admin
// created but never priced/stocked — they have no grades, no price, no
// purchasable variant, so the storefront treats them as if they didn't
// exist (no PDP, no listing, no search hit, no sitemap URL).
export const PUBLIC_PRODUCT_FILTER = {
	isActive: true,
	isArchived: { $ne: true },
	"variants.0": { $exists: true },
} as const;

/**
 * Catalog cascade: a product is only visible when its own `isActive` is true
 * AND its parent category is live AND its (category-scoped) brand is live.
 * Hidden categories/brands therefore drop their products from every shopper
 * surface even though the product row itself is still active.
 *
 * Categories and grades with `isActive: true` are included in storefront visibility.
 */
export interface CatalogVisibility {
	// `null` means the cascade lookup failed this render — callers then skip
	// the extra constraints and fall back to the base public filter rather
	// than 500-ing the whole storefront route over a transient read error.
	activeCategorySlugs: string[] | null;
	hiddenBrandPairs: Array<{ categorySlug: string; brandSlug: string }>;
}

async function loadCatalogVisibility(): Promise<CatalogVisibility> {
	await connectDB();
	const [categories, hiddenBrands] = await Promise.all([
		CategoryModel.find({ isActive: true }).select("slug").lean<Array<{ slug: string }>>(),
		BrandModel.find({ isActive: false }).select("slug categorySlugs").lean<Array<{ slug: string; categorySlugs: string[] }>>(),
	]);
	return {
		activeCategorySlugs: categories.map((category) => category.slug),
		hiddenBrandPairs: hiddenBrands.flatMap((brand) =>
			(brand.categorySlugs ?? []).map((categorySlug) => ({
				categorySlug,
				brandSlug: brand.slug,
			})),
		),
	};
}

// The cascade rarely changes (a category/brand toggle), yet it was being
// recomputed — two finds — on EVERY product read, including the uncached PDP
// live-commerce overlay. Cache it on the shared storefront tag/TTL so it costs
// one round-trip per hour (admin busts the tags via /api/revalidate) instead of
// per request. Tags mirror CACHE_TAGS in cached.ts; kept literal to avoid a cycle.
const loadCatalogVisibilityCached = unstable_cache(loadCatalogVisibility, ["storefront-catalog-visibility"], {
	revalidate: process.env.NODE_ENV === "production" ? 3600 : 1,
	tags: ["storefront", "catalog"],
});

export async function resolveCatalogVisibility(): Promise<CatalogVisibility> {
	try {
		// Errors propagate out of the cached call (so a transient failure is never
		// cached) and we fall back to the no-cascade behaviour for this render only.
		return await loadCatalogVisibilityCached();
	} catch (error) {
		logger.error({ error }, "resolveCatalogVisibility failed; serving catalog without the visibility cascade this render");
		return { activeCategorySlugs: null, hiddenBrandPairs: [] };
	}
}

/**
 * Mutates a product `$match` / `findOne` filter in place, ANDing the cascade
 * constraints so they compose with any caller-supplied `categorySlug` /
 * `brandSlug` filter without clobbering it.
 */
export function applyCatalogVisibility(filter: Record<string, unknown>, visibility: CatalogVisibility): void {
	if (visibility.activeCategorySlugs === null) {
		return;
	}
	const andClauses: Record<string, unknown>[] = [{ categorySlug: { $in: visibility.activeCategorySlugs } }];
	if (visibility.hiddenBrandPairs.length > 0) {
		andClauses.push({
			$nor: visibility.hiddenBrandPairs.map((pair) => ({
				categorySlug: pair.categorySlug,
				brandSlug: pair.brandSlug,
			})),
		});
	}
	const existing = Array.isArray(filter.$and) ? (filter.$and as Record<string, unknown>[]) : [];
	filter.$and = [...existing, ...andClauses];
}

/**
 * Public sort modes. Includes "price-asc" / "price-desc" which require an
 * aggregation pipeline (see `getProductsPage`) because variant
 * prices live inside an array.
 */
export type SortOption = "newest" | "recently-updated" | "price-asc" | "price-desc" | "name-asc";

export interface ProductFilters {
	/** Single category slug — drives URL routing. Use `categorySlugs` for multi. */
	categorySlug?: string;
	/** Multi-category — used by global search. */
	categorySlugs?: string[];
	/** Brand slugs — caller passes one or many; empty/missing = "any brand". */
	brandSlugs?: string[];
	/** Grade slugs — at least one variant must match. */
	gradeSlugs?: string[];
	/** Inclusive variant price bounds in rupees. */
	minPriceRupees?: number;
	maxPriceRupees?: number;
	/**
	 * Admin-defined per-category attribute filter. Keys are `Attribute.slug`,
	 * values are one or more allowed option strings. A product matches when
	 * at least one variant satisfies every attribute axis.
	 */
	attributes?: Record<string, string[]>;
	/** Featured-only filter for the homepage strip. */
	isFeatured?: boolean;
	/** Only return products with at least one in-stock variant (`quantity > 0`). */
	inStockOnly?: boolean;
	/** Free-text search across name. */
	search?: string;
	/** Cap result size; default 24. */
	limit?: number;
	/** 1-based page number; default 1. */
	page?: number;
	/** Sort mode. */
	sort?: SortOption;
	/** Live offer slug — limits listing to products in that promotion's catalog scope. */
	offerSlug?: string;
	/** Products that expose this attribute axis (glossary listings). */
	attributeAxisSlug?: string;
}

/** Result type for paginated product lists. */
export interface ProductPage {
	products: Product[];
	total: number;
	page: number;
	pageSize: number;
	pageCount: number;
}

export type SortSpec = Record<string, 1 | -1>;

export function buildSort(sort: SortOption | undefined): SortSpec {
	switch (sort) {
		// Every mode ends with `_id` so ties (same price / timestamp / name)
		// have a stable order — otherwise `$skip` pagination can repeat or
		// drop products between pages.
		// Price sorts use the stored `Product.minPriceRupees` (maintained on every
		// variant write, indexed with the category visibility prefix).
		case "price-asc":
			return { minPriceRupees: 1, createdAt: -1, _id: -1 };
		case "price-desc":
			return { minPriceRupees: -1, createdAt: -1, _id: -1 };
		case "name-asc":
			return { name: 1, _id: 1 };
		case "recently-updated":
			return { updatedAt: -1, createdAt: -1, _id: -1 };
		case "newest":
		default:
			return { createdAt: -1, _id: -1 };
	}
}

/**
 * Variant-level `$elemMatch` clause. Returns `null` if the caller didn't
 * supply any variant-level constraints, so we can skip the elemMatch and
 * fall back to the cheaper top-level match.
 *
 * Co-locating all variant filters in a single `$elemMatch` is critical:
 * it forces Mongo to find a *single variant* that satisfies every
 * condition — otherwise filtering by `priceRupees: 50000` AND
 * `attributes.storage: "256GB"` would match a product with a cheap-and-
 * small variant + a separate expensive-and-large variant, which is not
 * what the customer expects.
 */
export function buildVariantElemMatch(filters: ProductFilters): Record<string, unknown> | null {
	const clause: Record<string, unknown> = {};

	if (filters.gradeSlugs && filters.gradeSlugs.length > 0) {
		clause.gradeSlug = { $in: filters.gradeSlugs };
	}

	const priceClause: Record<string, number> = {};
	if (typeof filters.minPriceRupees === "number" && Number.isFinite(filters.minPriceRupees)) {
		priceClause.$gte = filters.minPriceRupees;
	}
	if (typeof filters.maxPriceRupees === "number" && Number.isFinite(filters.maxPriceRupees)) {
		priceClause.$lte = filters.maxPriceRupees;
	}
	if (Object.keys(priceClause).length > 0) {
		clause.priceRupees = priceClause;
	}

	if (filters.attributes) {
		for (const [slug, values] of Object.entries(filters.attributes)) {
			if (values.length > 0) {
				clause[`attributes.${slug}`] = { $in: values };
			}
		}
	}

	if (filters.inStockOnly) {
		clause.quantity = { $gt: 0 };
	}

	return Object.keys(clause).length > 0 ? clause : null;
}

/** Top-level `$match`. Variants are handled separately via `$elemMatch`. */
export function buildTopLevelMatch(filters: ProductFilters): Record<string, unknown> {
	const match: Record<string, unknown> = { ...PUBLIC_PRODUCT_FILTER };

	if (filters.categorySlug) {
		match.categorySlug = filters.categorySlug;
	}
	if (filters.categorySlugs && filters.categorySlugs.length > 0) {
		match.categorySlug = { $in: filters.categorySlugs };
	}
	if (filters.isFeatured !== undefined) {
		match.isFeatured = filters.isFeatured;
	}

	if (filters.brandSlugs && filters.brandSlugs.length > 0) {
		match.brandSlug = { $in: Array.from(new Set(filters.brandSlugs)) };
	}

	const orClauses: Array<Record<string, unknown>[]> = [];

	if (filters.search) {
		const term = filters.search.trim();
		const pattern = escapeRegex(term);
		if (pattern) {
			// Name, plus brand/category slugs ("samsung", "used-phones") so a
			// brand or category search still hits without a lookup round-trip.
			const slugPattern = escapeRegex(term.toLowerCase().replace(/\s+/g, "-"));
			orClauses.push([
				{ name: { $regex: new RegExp(pattern, "i") } },
				{ brandSlug: { $regex: new RegExp(slugPattern, "i") } },
				{ categorySlug: { $regex: new RegExp(slugPattern, "i") } },
			]);
		}
	}

	if (filters.attributeAxisSlug?.trim()) {
		const axisSlug = filters.attributeAxisSlug.trim();
		orClauses.push([{ attributeSlugs: axisSlug }, { [`variants.attributes.${axisSlug}`]: { $exists: true } }]);
	}

	if (orClauses.length === 1) {
		match.$or = orClauses[0];
	} else if (orClauses.length > 1) {
		match.$and = orClauses.map((clauses) => ({ $or: clauses }));
	}

	return match;
}
