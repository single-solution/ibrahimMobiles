/**
 * Storefront read caching, layered correctly.
 *
 * Two distinct cache tiers — both used here, doing different jobs:
 *
 *   1. React `cache()` — dedupes calls within a **single render**. If
 *      `generateMetadata` and the page body both ask for the same category
 *      lookup, only one underlying call happens.
 *
 *   2. Next.js `unstable_cache` — dedupes across **HTTP requests** for a
 *      1h window. Admin mutations bust the tags below through the web app's
 *      `POST /api/revalidate` (separate deployment), so the long TTL is
 *      only a safety net. Free-text search and arbitrary filter combos are
 *      NOT cross-request cached (unbounded keys) — React `cache()` only.
 *
 * RSC pages / layouts / metadata generators must consume these wrappers
 * instead of the raw helpers, otherwise we leak work onto the hot path.
 */
import { unstable_cache } from "next/cache";
import { cache } from "react";

import {
	Brand as BrandModel,
	Product as ProductModel,
	Setting as SettingModel,
	connectDB,
	getIntegrationSettings as getIntegrationSettingsRaw,
	getIntegrationSettingsOrThrow,
	getStoreSettings as getStoreSettingsRaw,
	listIndexableIntentSurfacesForSitemap,
} from "@store/db";
import {
	CHAT_SETTING_DB_KEY_LIST,
	INTEGRATION_SETTING_DEFAULTS,
	resolveIntegrationSettings,
	STORE_SETTING_DEFAULTS,
	type IntegrationSettingsValues,
	type Product,
	type StoreSettings,
} from "@store/shared";

import {
	PUBLIC_PRODUCT_FILTER,
	applyCatalogVisibility,
	resolveCatalogVisibility,
	getBrandBySlug as getBrandBySlugRaw,
	getBrands as getBrandsRaw,
	getGradeCounts as getGradeCountsRaw,
	getAttributes as getAttributesRaw,
	getAttributeGlossaryEntry as getAttributeGlossaryEntryRaw,
	getCategories as getCategoriesRaw,
	getCategoryMetaBySlug as getCategoryMetaBySlugRaw,
	getGradeGlossaryEntry as getGradeGlossaryEntryRaw,
	getGrades as getGradesRaw,
	getOffers as getOffersRaw,
	getActiveOffers as getActiveOffersRaw,
	getCatalogDeals as getCatalogDealsRaw,
	getPopularProducts as getPopularProductsRaw,
	getProductBySlug as getProductBySlugRaw,
	getProducts as getProductsRaw,
	getProductsPage as getProductsPageRaw,
	getSeoSurface as getSeoSurfaceRaw,
	getSitemapAttributes as getSitemapAttributesRaw,
	getSitemapGrades as getSitemapGradesRaw,
	hasAnyProducts as hasAnyProductsRaw,
	searchCatalog as searchCatalogRaw,
	type ProductFilters,
	type ProductPage,
} from "@/lib/core/queries";
import { getFacets as getFacetsRaw } from "@/lib/core/facets";
import type { AttributeFacet } from "@/lib/core/facets";

/** Umbrella tag on every storefront read — busting it flushes everything. */
export const STOREFRONT_CACHE_TAG = "storefront";

/**
 * Granular tags (every entry also carries `STOREFRONT_CACHE_TAG`):
 *  - `settings` — store / integration / SEO / chat / verification settings, site JSON-LD
 *  - `catalog`  — products, categories, brands, grades, attributes, facets, SEO surfaces, sitemap
 *  - `offers`   — offers, active offers, catalog deals
 * Admin busts these via `POST /api/revalidate` (`{ tags: [...] }`).
 */
export const CACHE_TAGS = {
	storefront: STOREFRONT_CACHE_TAG,
	settings: "settings",
	catalog: "catalog",
	offers: "offers",
} as const;

const isProduction = process.env.NODE_ENV === "production";

/** Seconds the cross-request layer holds onto storefront reads (safety net; admin busts tags). */
export const STOREFRONT_CACHE_TTL_SECONDS = isProduction ? 3600 : 1;

/**
 * Offers carry schedule windows (start/end timestamps evaluated when the
 * entry is filled), so they refresh more often than the rest of the catalog
 * so a scheduled promotion starts/ends within ~5 minutes without a bust.
 */
const OFFERS_CACHE_TTL_SECONDS = isProduction ? 300 : 1;

const SETTINGS_OPTS = { revalidate: STOREFRONT_CACHE_TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG, CACHE_TAGS.settings] };
const CATALOG_OPTS = { revalidate: STOREFRONT_CACHE_TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG, CACHE_TAGS.catalog] };
/** Catalog reads whose prices/scope also depend on live offers. */
const CATALOG_OFFERS_OPTS = { revalidate: STOREFRONT_CACHE_TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG, CACHE_TAGS.catalog, CACHE_TAGS.offers] };
const OFFERS_OPTS = { revalidate: OFFERS_CACHE_TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG, CACHE_TAGS.offers] };

/* ─────────── two-tier dedupe (unstable_cache + React cache) ─────────── */

const loadStoreSettings = unstable_cache(
	async (): Promise<StoreSettings> => {
		const settings = await getStoreSettingsRaw();
		// `getStoreSettings` swallows Mongo errors and returns the factory
		// defaults by reference — never pin those in the 1h data cache.
		if (settings === STORE_SETTING_DEFAULTS) {
			throw new Error("store settings unavailable");
		}
		return settings;
	},
	["storefront-settings-v2"],
	SETTINGS_OPTS,
);

// Throws inside the cache so a Mongo outage's env fallback is never cached for an hour.
const loadIntegrationSettingsStrict = unstable_cache(() => getIntegrationSettingsOrThrow(), ["storefront-integration-settings"], SETTINGS_OPTS);

async function loadIntegrationSettings(): Promise<IntegrationSettingsValues> {
	try {
		// Same defensive layering as store settings: an entry cached by an older
		// deployment lacks fields added since; resolve again so they get their
		// env fallback instead of `undefined`.
		return resolveIntegrationSettings({ ...INTEGRATION_SETTING_DEFAULTS, ...(await loadIntegrationSettingsStrict()) });
	} catch {
		return getIntegrationSettingsRaw();
	}
}

/** Cross-request (1h, tag-busted) + per-render dedupe — settings power the root layout. */
export const getStoreSettingsCached = cache(async (): Promise<StoreSettings> => {
	try {
		// Layer over the defaults: a data-cache entry written by an older
		// deployment lacks settings added since (the cache outlives deploys),
		// and consumers call string methods on every field.
		return { ...STORE_SETTING_DEFAULTS, ...(await loadStoreSettings()) };
	} catch {
		return STORE_SETTING_DEFAULTS;
	}
});

/**
 * Every loose `Setting` row the storefront reads outside `StoreSettings`
 * (SEO templates, organization JSON-LD, engine verifications, chat widget)
 * in ONE cached entry — previously four separate entries/round-trips.
 */
const STOREFRONT_SETTING_DOC_KEYS = [
	"seo.storeName",
	"seo.titleTemplate",
	"seo.defaultDescription",
	"seo.ogImageDefault",
	"store.logo",
	"seo.organization.legalName",
	"seo.organization.contactPhone",
	"seo.organization.contactEmail",
	"seo.organization.address",
	"seo.organization.sameAs",
	"seo.googleSiteVerification",
	"seo.bingSiteVerification",
	"seo.yandexSiteVerification",
	"seo.facebookDomainVerification",
	...CHAT_SETTING_DB_KEY_LIST,
];

export interface SettingDoc {
	key: string;
	value: unknown;
}

const loadStorefrontSettingDocs = unstable_cache(
	async (): Promise<SettingDoc[]> => {
		// Errors propagate so a transient failure is never cached.
		await connectDB();
		const docs = await SettingModel.find({ key: { $in: STOREFRONT_SETTING_DOC_KEYS } })
			.select({ _id: 0, key: 1, value: 1 })
			.lean<SettingDoc[]>();
		return docs.map((doc) => ({ key: doc.key, value: doc.value }));
	},
	["storefront-setting-docs-v1"],
	SETTINGS_OPTS,
);

/** Cached (1h, `settings` tag) loose Setting rows. Throws on Mongo failure — callers fall back. */
export const getStorefrontSettingDocsCached = cache((): Promise<SettingDoc[]> => loadStorefrontSettingDocs());

/** Cross-request (1h, tag-busted) + per-render dedupe — image origin + integrations in layout. */
export const getIntegrationSettingsCached = cache(loadIntegrationSettings);

const loadCategoryMetaBySlug = unstable_cache((slug: string) => getCategoryMetaBySlugRaw(slug), ["storefront-category-by-slug"], CATALOG_OPTS);

/** Cross-request (30s, tag-busted on admin edit) + per-render dedupe.
 *  Powers the category meta on `/shop/[category]` and the PDP shell. */
export const getCategoryBySlugCached = cache(loadCategoryMetaBySlug);

const loadProductBySlug = unstable_cache((slug: string) => getProductBySlugRaw(slug), ["storefront-product-by-slug"], CATALOG_OPTS);

/**
 * Cross-request cached product shell. Pricing/stock on `variants[]` here
 * may be up to `STOREFRONT_CACHE_TTL_SECONDS` stale — the PDP overlays
 * fresh per-variant commerce from `getProductLiveCommerce`
 * inside a Suspense boundary, so the shell is fine to cache.
 *
 * Admin product/variant mutations call `bustAdminCaches()`, which flushes
 * the `storefront` tag so the next render fetches a fresh shell.
 */
export const getProductBySlugCached = cache(loadProductBySlug);

const loadBrandBySlug = unstable_cache((slug: string, categorySlug: string) => getBrandBySlugRaw(slug, categorySlug), ["storefront-brand-by-slug"], CATALOG_OPTS);

/** Cross-request (30s, tag-busted on admin edit) + per-render dedupe. */
export const getBrandBySlugCached = cache(loadBrandBySlug);

/* ─────────── cross-request dedupe (Next.js unstable_cache) ─────────── */

export const hasAnyProductsCached = unstable_cache(() => hasAnyProductsRaw(), ["storefront-has-any-products"], CATALOG_OPTS);

export const getCategoriesCached = unstable_cache(() => getCategoriesRaw(), ["storefront-categories"], CATALOG_OPTS);

/**
 * Cached grade descriptors. Drives every `<GradeBadge>` / filter sidebar /
 * `<GradeShowcase>` instance on the storefront. Tagged with
 * `STOREFRONT_CACHE_TAG` so admin edits via `PUT /api/grades/:id` (which
 * calls `bustAdminCaches()` → `revalidateTag`) surface immediately.
 */
export const getGradesCached = unstable_cache(() => getGradesRaw(), ["storefront-grades"], CATALOG_OPTS);

export const getAttributesCached = unstable_cache(() => getAttributesRaw(), ["storefront-attributes"], CATALOG_OPTS);

export const getGradeGlossaryEntryCached = unstable_cache(
	(categorySlug: string, gradeSlug: string) => getGradeGlossaryEntryRaw(categorySlug, gradeSlug),
	["storefront-grade-glossary"],
	CATALOG_OPTS,
);

export const getAttributeGlossaryEntryCached = unstable_cache(
	(categorySlug: string, attributeSlug: string) => getAttributeGlossaryEntryRaw(categorySlug, attributeSlug),
	["storefront-attribute-glossary"],
	CATALOG_OPTS,
);

export const getSeoSurfaceCached = unstable_cache(
	(categorySlug: string, brandSlug: string, gradeSlug: string) => getSeoSurfaceRaw({ categorySlug, brandSlug, gradeSlug }),
	["storefront-seo-surface"],
	CATALOG_OPTS,
);

export const getBrandsCached = unstable_cache((categorySlug?: string) => getBrandsRaw(categorySlug), ["storefront-brands"], CATALOG_OPTS);

export const getGradeCountsCached = unstable_cache((categorySlug: string) => getGradeCountsRaw(categorySlug), ["storefront-grade-counts"], CATALOG_OPTS);

export const getOffersCached = unstable_cache(() => getOffersRaw(), ["storefront-offers"], OFFERS_OPTS);

export const getActiveOffersCached = unstable_cache(() => getActiveOffersRaw(), ["storefront-active-offers"], OFFERS_OPTS);

export const getCatalogDealsCached = unstable_cache(() => getCatalogDealsRaw(), ["storefront-catalog-deals"], OFFERS_OPTS);

/**
 * Homepage hero — the most recently updated in-stock products across
 * every active category. Sorting by `updatedAt` (Mongoose timestamps)
 * means a restock bumps the SKU back into the hero without flipping
 * any curated flag.
 */
const getHomeHeroProductsInner = unstable_cache(
	async (limit: number): Promise<Product[]> => {
		return getProductsRaw({
			sort: "recently-updated",
			inStockOnly: true,
			limit,
		});
	},
	["storefront-hero-products-v6"],
	CATALOG_OPTS,
);

export function getHomeHeroProductsCached(limit: number): Promise<Product[]> {
	return getHomeHeroProductsInner(limit);
}

/**
 * Shop category banner — in-stock products from every active category
 * except the one the customer is browsing.
 */
const getShopHeroProductsInner = unstable_cache(
	async (limit: number, excludeCategorySlug: string): Promise<Product[]> => {
		const categories = await getCategoriesRaw();
		const otherCategorySlugs = categories.filter((category) => category.isActive && category.slug !== excludeCategorySlug).map((category) => category.slug);

		if (otherCategorySlugs.length === 0) {
			return [];
		}

		return getProductsRaw({
			sort: "recently-updated",
			inStockOnly: true,
			limit,
			categorySlugs: otherCategorySlugs,
		});
	},
	["storefront-shop-hero-products-v1"],
	CATALOG_OPTS,
);

export function getShopHeroProductsCached(limit: number, excludeCategorySlug: string): Promise<Product[]> {
	return getShopHeroProductsInner(limit, excludeCategorySlug);
}

/**
 * Cached `getProductsPage` — the heavy aggregation that powers
 * `/[category]`. Only **bounded** filter shapes (see `isBoundedFilterSet`)
 * go through the cross-request `unstable_cache`; free-text search and
 * arbitrary attribute/price combos would create unbounded cache keys, so
 * they're deduped per render only (React `cache()` keyed on the stable key).
 */
const getProductsPageInner = unstable_cache(
	async (cacheKey: string): Promise<ProductPage> => {
		const filters = JSON.parse(cacheKey) as ProductFilters;
		return getProductsPageRaw(filters);
	},
	["storefront-products-page-v3"],
	CATALOG_OFFERS_OPTS,
);

const getProductsPagePerRender = cache(async (cacheKey: string): Promise<ProductPage> => getProductsPageRaw(JSON.parse(cacheKey) as ProductFilters));

const SITEMAP_PRODUCT_LIMIT = 5_000;

const loadSitemapProductsInner = unstable_cache(
	async () => {
		await connectDB();
		const filter: Record<string, unknown> = { ...PUBLIC_PRODUCT_FILTER };
		applyCatalogVisibility(filter, await resolveCatalogVisibility());
		return ProductModel.find(filter)
			.select({ slug: 1, categorySlug: 1, updatedAt: 1 })
			.sort({ updatedAt: -1 })
			.limit(SITEMAP_PRODUCT_LIMIT)
			.lean<Array<{ slug: string; categorySlug: string; updatedAt?: Date }>>();
	},
	["storefront-sitemap-products"],
	CATALOG_OPTS,
);

export function getSitemapProductsCached() {
	return loadSitemapProductsInner();
}

const loadSitemapBrandsInner = unstable_cache(
	async () => {
		await connectDB();
		return BrandModel.find({ isActive: true }).select({ slug: 1 }).lean<Array<{ slug: string }>>();
	},
	["storefront-sitemap-brands"],
	CATALOG_OPTS,
);

export function getSitemapBrandsCached() {
	return loadSitemapBrandsInner();
}

const loadSitemapGradesInner = unstable_cache(async () => getSitemapGradesRaw(), ["storefront-sitemap-grades"], CATALOG_OPTS);

export function getSitemapGradesCached() {
	return loadSitemapGradesInner();
}

const loadSitemapAttributesInner = unstable_cache(async () => getSitemapAttributesRaw(), ["storefront-sitemap-attributes"], CATALOG_OPTS);

export function getSitemapAttributesCached() {
	return loadSitemapAttributesInner();
}

const loadSitemapIntentSurfacesInner = unstable_cache(async () => listIndexableIntentSurfacesForSitemap(), ["storefront-sitemap-intent-surfaces"], CATALOG_OPTS);

export function getSitemapIntentSurfacesCached() {
	return loadSitemapIntentSurfacesInner();
}

export function getProductsPageCached(filters: ProductFilters): Promise<ProductPage> {
	const key = stableFilterKey(filters);
	return isBoundedFilterSet(filters) ? getProductsPageInner(key) : getProductsPagePerRender(key);
}

/**
 * Cross-request cached facets — the filter sidebar's attribute aggregation.
 * Keyed by the same canonical filter serialization as the products page so a
 * `/[category]` listing and its `/api/facets` companion share one Atlas
 * round-trip. Same bounded-shape rule as `getProductsPageCached`.
 */
const getFacetsInner = unstable_cache(
	async (cacheKey: string): Promise<AttributeFacet[]> => {
		return getFacetsRaw(JSON.parse(cacheKey) as ProductFilters);
	},
	["storefront-facets-v2"],
	CATALOG_OPTS,
);

const getFacetsPerRender = cache(async (cacheKey: string): Promise<AttributeFacet[]> => getFacetsRaw(JSON.parse(cacheKey) as ProductFilters));

export function getFacetsCached(filters: ProductFilters): Promise<AttributeFacet[]> {
	const key = stableFilterKey(filters);
	return isBoundedFilterSet(filters) ? getFacetsInner(key) : getFacetsPerRender(key);
}

/** Deepest listing page kept in the cross-request cache (crawlers paginate). */
const MAX_CACHED_PAGE = 10;

/**
 * True when a filter object has a small, enumerable key space — category /
 * single brand / single grade / offer / sort / page — i.e. the unfiltered
 * and SEO-surface listings. Free text, attribute axes, price bounds and
 * multi-select combos are unbounded and must not fill the data cache.
 */
export function isBoundedFilterSet(filters: ProductFilters): boolean {
	if (filters.search?.trim()) {
		return false;
	}
	if (filters.attributes && Object.keys(filters.attributes).length > 0) {
		return false;
	}
	if (filters.minPriceRupees !== undefined || filters.maxPriceRupees !== undefined) {
		return false;
	}
	if ((filters.brandSlugs?.length ?? 0) > 1 || (filters.gradeSlugs?.length ?? 0) > 1) {
		return false;
	}
	if ((filters.page ?? 1) > MAX_CACHED_PAGE) {
		return false;
	}
	return true;
}

/** Sort keys for a stable cache identity regardless of insertion order. */
function stableFilterKey(filters: ProductFilters): string {
	const stable = Object.keys(filters)
		.sort()
		.reduce<Record<string, unknown>>((acc, key) => {
			const value = (filters as Record<string, unknown>)[key];
			if (value !== undefined) {
				acc[key] = value;
			}
			return acc;
		}, {});
	return JSON.stringify(stable);
}

/**
 * Relevance search for the chat assistant. Free-text keys are unbounded, so
 * this is deduped per request only (React `cache()`), never written to the
 * cross-request data cache.
 */
const searchAssistantCatalogInner = cache(async (cacheKey: string): Promise<Product[]> => {
	return searchCatalogRaw(JSON.parse(cacheKey) as ProductFilters);
});

export function searchAssistantCatalogCached(filters: ProductFilters): Promise<Product[]> {
	return searchAssistantCatalogInner(stableFilterKey(filters));
}

/**
 * Cross-request cached best-sellers (derived from order history). Public
 * product summaries only — used by the assistant's `get_top_products` tool.
 */
const getPopularProductsInner = unstable_cache(async (limit: number): Promise<Product[]> => getPopularProductsRaw(limit), ["assistant-popular-products-v1"], CATALOG_OPTS);

export function getPopularProductsCached(limit: number): Promise<Product[]> {
	return getPopularProductsInner(limit);
}
