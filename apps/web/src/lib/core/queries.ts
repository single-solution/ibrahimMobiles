/**
 * Server-side data layer for the public storefront.
 *
 * All queries here:
 *   - Run on the server (these are async functions imported by RSC pages /
 *     route handlers — never bundled to the client).
 *   - Use Mongoose `lean()` so we never serialise hydrated documents.
 *   - Apply the public visibility filter
 *     (`isActive: true, isArchived: { $ne: true }`) so a draft / archived
 *     product never leaks to a customer.
 *   - Return the public catalog types from `@store/shared` so storefront
 *     components only ever see customer-safe shapes.
 */

import { type PipelineStage } from "mongoose";

import { Brand as BrandModel, Order as OrderModel, Product as ProductModel, connectDB } from "@store/db";
import { logger, type Brand, type Product } from "@store/shared";

import { toBrand, toProduct, type BrandLean, type ProductLean } from "@/lib/core/serializers";
import {
	applyCatalogVisibility,
	buildSort,
	buildTopLevelMatch,
	buildVariantElemMatch,
	PUBLIC_PRODUCT_FILTER,
	resolveCatalogVisibility,
	type ProductFilters,
	type ProductPage,
} from "@/lib/core/catalogFilters";

/** Default page size when a caller doesn't override `limit`. */
const DEFAULT_PRODUCT_PAGE_SIZE = 24;
/** Hard cap on page size — guards against scraping/over-fetch. */
const MAX_PRODUCT_PAGE_SIZE = 60;
/** Minimum and maximum 1-based page index accepted from the URL. */
const MIN_PAGE_NUMBER = 1;
const MAX_PAGE_NUMBER = 10_000;

/**
 * Atlas Search config for the assistant's `searchCatalog`. The index is
 * created in Atlas (see `docs/setup.md`). When the
 * deployment isn't on Atlas — or the index doesn't exist yet — the first
 * `$search` call throws; we fall back to the regex path and retry Atlas
 * after a cooldown (a transient Atlas hiccup must not disable relevance search
 * for the lifetime of a warm function), so local dev and self-hosted Mongo
 * keep working with zero config.
 */
const ATLAS_SEARCH_INDEX = process.env.MONGODB_SEARCH_INDEX?.trim() || "products_search";
const ATLAS_SEARCH_ENABLED = process.env.ATLAS_SEARCH_ENABLED !== "false";
/** Over-fetch factor so the post-`$search` visibility `$match` still fills the page. */
const SEARCH_CANDIDATE_MULTIPLIER = 4;
/** How long to use the regex fallback after an Atlas Search failure before trying Atlas again. */
const ATLAS_SEARCH_RETRY_COOLDOWN_MS = 5 * 60 * 1000;
/** Epoch ms before which Atlas Search is skipped (0 = try it). */
let atlasSearchRetryAt = 0;

/**
 * Build a category+brand → `{ slug, name }` lookup. Used by the product
 * serializer to fill in `brandName` without an N+1 round-trip.
 */
async function buildBrandLookup(): Promise<Map<string, { slug: string; name: string }>> {
	const brands = await BrandModel.find().select("slug name categorySlugs").lean<BrandLean[]>();
	return new Map(brands.flatMap((brand) => brand.categorySlugs.map((categorySlug) => [`${categorySlug}:${brand.slug}`, { slug: brand.slug, name: brand.name }] as const)));
}

/**
 * All active brands with the live product count for each. Used by the
 * homepage brand strip and the brand select on shop pages.
 */
export async function getBrands(categorySlug?: string): Promise<Brand[]> {
	await connectDB();

	const brandFilter: Record<string, unknown> = { isActive: true };
	const productFilter: Record<string, unknown> = { ...PUBLIC_PRODUCT_FILTER };
	if (categorySlug) {
		brandFilter.categorySlugs = categorySlug;
		productFilter.categorySlug = categorySlug;
	}

	const [brands, counts] = await Promise.all([
		BrandModel.find(brandFilter).sort({ name: 1, _id: 1 }).lean<BrandLean[]>(),
		ProductModel.aggregate<{ _id: string; count: number }>([{ $match: productFilter }, { $group: { _id: "$brandSlug", count: { $sum: 1 } } }]),
	]);
	const countByBrandSlug = new Map(counts.map((row) => [row._id, row.count]));

	return brands.map((brand) => toBrand(brand, countByBrandSlug.get(brand.slug) ?? 0));
}

/**
 * Product counts per grade slug within a category (one count per product
 * that has at least one variant in that grade).
 */
export async function getGradeCounts(categorySlug: string): Promise<Record<string, number>> {
	await connectDB();
	const rows = await ProductModel.aggregate<{ _id: string; count: number }>([
		{
			$match: {
				...PUBLIC_PRODUCT_FILTER,
				categorySlug,
			},
		},
		{ $unwind: "$variants" },
		{
			$group: {
				_id: { productId: "$_id", gradeSlug: "$variants.gradeSlug" },
			},
		},
		{
			$group: {
				_id: "$_id.gradeSlug",
				count: { $sum: 1 },
			},
		},
	]);
	return Object.fromEntries(rows.map((row) => [row._id, row.count]));
}

/**
 * One brand, by slug. Returns null if it doesn't exist or has been deactivated.
 */
export async function getBrandBySlug(slug: string, categorySlug?: string): Promise<Brand | null> {
	await connectDB();
	const filter: Record<string, unknown> = { slug, isActive: true };
	if (categorySlug) {
		filter.categorySlugs = categorySlug;
	}
	const brand = await BrandModel.findOne(filter).lean<BrandLean>();
	if (!brand) {
		return null;
	}
	const count = await ProductModel.countDocuments({
		...PUBLIC_PRODUCT_FILTER,
		brandSlug: brand.slug,
	});
	return toBrand(brand, count);
}

export async function getProducts(options: ProductFilters = {}): Promise<Product[]> {
	const page = await getProductsPage(options);
	return page.products;
}

export async function getProductsPage(options: ProductFilters = {}): Promise<ProductPage> {
	const offerSlug = options.offerSlug?.trim();
	if (offerSlug) {
		const { resolveProductsPageForOfferSlug } = await import("@/lib/pricing/offerProductListing");
		return resolveProductsPageForOfferSlug(offerSlug, options);
	}

	await connectDB();
	const pageSize = clampInt(options.limit, MIN_PAGE_NUMBER, MAX_PRODUCT_PAGE_SIZE, DEFAULT_PRODUCT_PAGE_SIZE);
	const page = clampInt(options.page, MIN_PAGE_NUMBER, MAX_PAGE_NUMBER, MIN_PAGE_NUMBER);

	const topMatch = buildTopLevelMatch(options);
	const variantMatch = buildVariantElemMatch(options);
	const matchStage: Record<string, unknown> = { ...topMatch };
	if (variantMatch) {
		matchStage.variants = { $elemMatch: variantMatch };
	}
	applyCatalogVisibility(matchStage, await resolveCatalogVisibility());

	const sortSpec = buildSort(options.sort);

	// `$sort` sits before `$facet` so `$match` + `$sort` can be served by an
	// index (sorts inside `$facet` are always in-memory).
	const pipeline: PipelineStage[] = [
		{ $match: matchStage },
		{ $sort: sortSpec },
		{
			$facet: {
				items: [{ $skip: (page - 1) * pageSize }, { $limit: pageSize }],
				meta: [{ $count: "total" }],
			},
		},
	];

	const [aggregateResult, brandLookup] = await Promise.all([ProductModel.aggregate<{ items: ProductLean[]; meta: { total: number }[] }>(pipeline), buildBrandLookup()]);

	const result = aggregateResult[0];
	const items = result?.items ?? [];
	const total = result?.meta?.[0]?.total ?? 0;

	if (items.length === 0) {
		return {
			products: [],
			total,
			page,
			pageSize,
			pageCount: Math.ceil(total / pageSize),
		};
	}

	const products: Product[] = [];
	for (const product of items) {
		const converted = toProduct(product, brandLookup);
		if (converted) {
			products.push(converted);
		}
	}

	return {
		products,
		total,
		page,
		pageSize,
		pageCount: Math.max(1, Math.ceil(total / pageSize)),
	};
}

function buildAtlasSearchStage(query: string): PipelineStage {
	// `compound.should` blends prefix (autocomplete) + full-token (text) matches
	// with light fuzziness, so "iphon", "iphone 13", a brand ("samsung") or a
	// category ("smartwatch") all rank sensibly. Public-visibility filtering is
	// applied in the `$match` that follows, not here.
	return {
		$search: {
			index: ATLAS_SEARCH_INDEX,
			compound: {
				should: [
					{
						autocomplete: {
							query,
							path: "name",
							fuzzy: { maxEdits: 1 },
							score: { boost: { value: 3 } },
						},
					},
					{
						text: {
							query,
							path: "name",
							fuzzy: { maxEdits: 1 },
							score: { boost: { value: 2 } },
						},
					},
					{ text: { query, path: ["brandSlug", "categorySlug"], fuzzy: { maxEdits: 1 } } },
				],
				minimumShouldMatch: 1,
			},
		},
	} as unknown as PipelineStage;
}

async function searchCatalogViaAtlas(query: string, filters: ProductFilters, limit: number): Promise<Product[]> {
	// Free text is handled by `$search`; every other filter (brand, category,
	// price, grade, stock) still flows through the shared match builders so
	// tool search and `/shop` browsing stay behaviourally identical.
	const { search: _text, ...structuredFilters } = filters;
	const topMatch = buildTopLevelMatch(structuredFilters);
	const variantMatch = buildVariantElemMatch(structuredFilters);
	const matchStage: Record<string, unknown> = { ...topMatch };
	if (variantMatch) {
		matchStage.variants = { $elemMatch: variantMatch };
	}
	applyCatalogVisibility(matchStage, await resolveCatalogVisibility());

	const pipeline: PipelineStage[] = [buildAtlasSearchStage(query), { $limit: limit * SEARCH_CANDIDATE_MULTIPLIER }, { $match: matchStage }, { $limit: limit }];

	const [rows, brandLookup] = await Promise.all([ProductModel.aggregate<ProductLean>(pipeline), buildBrandLookup()]);

	const products: Product[] = [];
	for (const row of rows) {
		const converted = toProduct(row, brandLookup);
		if (converted) {
			products.push(converted);
		}
	}
	return products;
}

/**
 * Relevance-ranked catalog search for the chat assistant.
 *
 * Strategy: Atlas Search first (typo-tolerant, multi-field, indexed → scales
 * to thousands of SKUs), with a transparent fall back to the existing regex
 * `getProductsPage` path when Atlas isn't available. With no `search` term it
 * is a plain filtered browse (cheapest first — suits "phones under 150k").
 */
export async function searchCatalog(filters: ProductFilters): Promise<Product[]> {
	await connectDB();
	const query = filters.search?.trim();
	const limit = clampInt(filters.limit, MIN_PAGE_NUMBER, MAX_PRODUCT_PAGE_SIZE, DEFAULT_PRODUCT_PAGE_SIZE);

	if (!query) {
		const page = await getProductsPage({ sort: "price-asc", ...filters });
		return page.products;
	}

	if (ATLAS_SEARCH_ENABLED && Date.now() >= atlasSearchRetryAt) {
		try {
			const results = await searchCatalogViaAtlas(query, filters, limit);
			atlasSearchRetryAt = 0;
			return results;
		} catch (error) {
			logger.warn({ error, retryInMs: ATLAS_SEARCH_RETRY_COOLDOWN_MS }, "Atlas Search unavailable for catalog search; using regex match until the cooldown ends");
			atlasSearchRetryAt = Date.now() + ATLAS_SEARCH_RETRY_COOLDOWN_MS;
		}
	}

	const page = await getProductsPage(filters);
	return page.products;
}

function clampInt(raw: number | undefined, min: number, max: number, fallback: number): number {
	if (typeof raw !== "number" || !Number.isFinite(raw)) {
		return fallback;
	}
	const truncated = Math.trunc(raw);
	if (truncated < min) {
		return min;
	}
	if (truncated > max) {
		return max;
	}
	return truncated;
}

/** One product by Mongo id. */
export async function getProductById(id: string): Promise<Product | null> {
	await connectDB();
	const filter: Record<string, unknown> = { _id: id, ...PUBLIC_PRODUCT_FILTER };
	applyCatalogVisibility(filter, await resolveCatalogVisibility());
	const product = await ProductModel.findOne(filter).lean<ProductLean>();
	if (!product) {
		return null;
	}
	const brandLookup = await buildBrandLookup();
	return toProduct(product, brandLookup);
}

/** Public products by id, returned in the order of `ids` (wishlist). Hidden / archived ids are skipped. */
export async function getProductsByIds(ids: readonly string[]): Promise<Product[]> {
	const valid = ids.filter((id) => /^[a-f0-9]{24}$/i.test(id));
	if (valid.length === 0) {
		return [];
	}
	await connectDB();
	const filter: Record<string, unknown> = { _id: { $in: valid }, ...PUBLIC_PRODUCT_FILTER };
	applyCatalogVisibility(filter, await resolveCatalogVisibility());
	const [docs, brandLookup] = await Promise.all([ProductModel.find(filter).lean<ProductLean[]>(), buildBrandLookup()]);
	const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
	return valid
		.map((id) => byId.get(id.toLowerCase()) ?? byId.get(id))
		.filter((doc): doc is ProductLean => Boolean(doc))
		.map((doc) => toProduct(doc, brandLookup))
		.filter((product): product is Product => product !== null);
}

/** Order statuses that count as a "sale" for popularity (mirrors search hints).
 *  Cancelled/refunded are excluded so a return doesn't sink a product. */
const POPULARITY_ORDER_STATUSES = ["pending-payment", "confirmed", "dispatched", "delivered"] as const;

/**
 * Best-sellers, derived live from order history (most-ordered public products).
 * Returns only public product summaries — no order/customer data or raw counts
 * leave this function. Order is preserved by popularity (highest first).
 */
export async function getPopularProducts(limit = 12): Promise<Product[]> {
	await connectDB();
	const topAgg = await OrderModel.aggregate<{ _id: unknown; count: number }>([
		{ $match: { status: { $in: POPULARITY_ORDER_STATUSES } } },
		{ $unwind: "$items" },
		{ $group: { _id: "$items.productId", count: { $sum: 1 } } },
		{ $sort: { count: -1, _id: 1 } },
		{ $limit: Math.max(1, limit) },
	]);
	const ids = topAgg.map((row) => row._id).filter(Boolean);
	if (ids.length === 0) {
		return [];
	}

	const filter: Record<string, unknown> = { _id: { $in: ids }, ...PUBLIC_PRODUCT_FILTER };
	applyCatalogVisibility(filter, await resolveCatalogVisibility());
	const docs = await ProductModel.find(filter).lean<ProductLean[]>();
	const brandLookup = await buildBrandLookup();

	const rank = new Map(ids.map((id, index) => [String(id), index]));
	const products: Product[] = [];
	for (const doc of docs) {
		const converted = toProduct(doc, brandLookup);
		if (converted) {
			products.push(converted);
		}
	}
	products.sort((first, second) => (rank.get(first.id) ?? 9_999) - (rank.get(second.id) ?? 9_999));
	return products;
}

/** One product by URL slug. */
export async function getProductBySlug(slug: string): Promise<Product | null> {
	await connectDB();
	const filter: Record<string, unknown> = {
		slug: slug.toLowerCase(),
		...PUBLIC_PRODUCT_FILTER,
	};
	applyCatalogVisibility(filter, await resolveCatalogVisibility());
	const product = await ProductModel.findOne(filter).lean<ProductLean>();
	if (!product) {
		return null;
	}
	const brandLookup = await buildBrandLookup();
	return toProduct(product, brandLookup);
}

/** Full public catalog for merchant feeds (no pagination). */
export async function getAllPublicProductsForFeed(): Promise<Product[]> {
	await connectDB();
	const filter: Record<string, unknown> = { ...PUBLIC_PRODUCT_FILTER };
	applyCatalogVisibility(filter, await resolveCatalogVisibility());
	const docs = await ProductModel.find(filter).lean<ProductLean[]>();
	const brandLookup = await buildBrandLookup();
	const products: Product[] = [];
	for (const doc of docs) {
		const converted = toProduct(doc, brandLookup);
		if (converted) {
			products.push(converted);
		}
	}
	return products;
}

export async function hasAnyProducts(): Promise<boolean> {
	await connectDB();
	const exists = await ProductModel.exists(PUBLIC_PRODUCT_FILTER);
	return Boolean(exists);
}

// Split out to keep this module focused on product reads; re-exported so callers
// keep importing everything from `@/lib/core/queries`.
export * from "@/lib/core/catalogFilters";
export * from "@/lib/core/catalogMetaQueries";
export * from "@/lib/core/offerQueries";
