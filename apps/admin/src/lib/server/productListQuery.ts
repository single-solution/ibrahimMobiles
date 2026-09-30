/**
 * Server-side product list query shared by the SSR seed loader (`cached.ts`)
 * and the paginated `GET /api/products` endpoint, so the first page and every
 * scrolled page use the same filter + sort.
 *
 * Filters mirror the products workspace: category (or the synthetic
 * "uncategorized" bucket), search (name / slug / brand), brand, grade, stock
 * rollup, storefront status, featured and photos. Facet counts (brand /
 * grade) are computed over category + search only — the same basis the
 * workspace used when it filtered client-side.
 */
import type { PipelineStage } from "mongoose";

import { Brand, Category, connectDB, getStoreSettings, Product } from "@store/db";
import { escapeRegex, MAX_INPUT_LENGTH, STORE_SETTING_DEFAULTS } from "@store/shared";

import type { ListResponse } from "@/lib/api/listOptions";
import { brandLookupKey, summariseProduct, type ProductLean } from "@/lib/serializers/product";
import { type BrandLean } from "@/lib/serializers/brand";
import type { AdminProductSummary } from "@/types/models";

export const UNCATEGORIZED_PRODUCT_CATEGORY = "uncategorized";

export type ProductStockFilter = "no_variants" | "all_out_of_stock" | "partial_stock" | "fully_stocked";

export interface ProductListParams {
	category?: string;
	search?: string;
	brands?: string[];
	grades?: string[];
	stock?: string;
	status?: string;
	featured?: string;
	photos?: string;
	page?: number;
	limit?: number;
}

export interface ProductListFacets {
	brands: Record<string, number>;
	grades: Record<string, number>;
}

export interface ProductListPage extends ListResponse<AdminProductSummary> {
	/** Category the page was built for (resolved default when none was asked). */
	categorySlug: string | null;
	facets: ProductListFacets;
}

const DEFAULT_LIMIT = 24;

/** Only the fields `summariseProduct` reads — keeps list payloads small. */
const PRODUCT_LIST_SELECT = {
	slug: 1,
	name: 1,
	categorySlug: 1,
	brandSlug: 1,
	isFeatured: 1,
	isActive: 1,
	isArchived: 1,
	images: 1,
	variants: 1,
	seo: 1,
	createdAt: 1,
	updatedAt: 1,
} as const;
const NAME_COLLATION = { locale: "en", strength: 2 } as const;

const IN_STOCK_VARIANT = { forceOutOfStock: { $ne: true }, quantity: { $gt: 0 } };
const OUT_OF_STOCK_VARIANT = { $or: [{ forceOutOfStock: true }, { quantity: { $not: { $gt: 0 } } }] };

const STOCK_FILTERS: Record<ProductStockFilter, Record<string, unknown>> = {
	no_variants: { "variants.0": { $exists: false } },
	all_out_of_stock: { "variants.0": { $exists: true }, variants: { $not: { $elemMatch: IN_STOCK_VARIANT } } },
	fully_stocked: { "variants.0": { $exists: true }, variants: { $not: { $elemMatch: OUT_OF_STOCK_VARIANT } } },
	partial_stock: { $and: [{ variants: { $elemMatch: IN_STOCK_VARIANT } }, { variants: { $elemMatch: OUT_OF_STOCK_VARIANT } }] },
};

export function parseCsvParam(value: string | null | undefined): string[] {
	if (!value) return [];
	return value
		.split(",")
		.map((entry) => entry.trim())
		.filter(Boolean)
		.slice(0, 50);
}

async function categoryClause(category: string | undefined): Promise<Record<string, unknown>> {
	if (!category) return {};
	if (category === UNCATEGORIZED_PRODUCT_CATEGORY) {
		const known = await Category.distinct("slug");
		return { categorySlug: { $nin: known } };
	}
	return { categorySlug: category };
}

async function searchClause(search: string): Promise<Record<string, unknown>> {
	if (!search) return {};
	const pattern = escapeRegex(search);
	const matchingBrands = await Brand.find({ name: { $regex: pattern, $options: "i" } }).distinct("slug");
	return {
		$or: [
			{ name: { $regex: pattern, $options: "i" } },
			{ slug: { $regex: pattern, $options: "i" } },
			{ brandSlug: { $regex: pattern, $options: "i" } },
			...(matchingBrands.length > 0 ? [{ brandSlug: { $in: matchingBrands } }] : []),
		],
	};
}

/** Category + search + archived guard — the basis for facet counts. */
async function buildBaseFilter(params: ProductListParams): Promise<Record<string, unknown>> {
	const search = (params.search ?? "").trim().slice(0, MAX_INPUT_LENGTH);
	const [category, searchFilter] = await Promise.all([categoryClause(params.category), searchClause(search)]);
	return { isArchived: { $ne: true }, ...category, ...searchFilter };
}

function buildRefinementClauses(params: ProductListParams): Record<string, unknown>[] {
	const clauses: Record<string, unknown>[] = [];
	if (params.brands && params.brands.length > 0) clauses.push({ brandSlug: { $in: params.brands } });
	if (params.grades && params.grades.length > 0) clauses.push({ "variants.gradeSlug": { $in: params.grades } });
	if (params.stock && params.stock in STOCK_FILTERS) clauses.push(STOCK_FILTERS[params.stock as ProductStockFilter]);
	if (params.status === "active") clauses.push({ isActive: true });
	if (params.status === "disabled") clauses.push({ isActive: { $ne: true } });
	if (params.featured === "yes") clauses.push({ isFeatured: true });
	if (params.featured === "no") clauses.push({ isFeatured: { $ne: true } });
	if (params.photos === "with") clauses.push({ "images.0": { $exists: true } });
	if (params.photos === "without") clauses.push({ "images.0": { $exists: false } });
	return clauses;
}

async function summarise(docs: ProductLean[]): Promise<AdminProductSummary[]> {
	if (docs.length === 0) return [];
	const brandSlugs = [...new Set(docs.map((doc) => doc.brandSlug))];
	const [brandDocs, storeSettings] = await Promise.all([Brand.find({ slug: { $in: brandSlugs } }).lean<BrandLean[]>(), getStoreSettings()]);
	const brandsByCategoryAndSlug = new Map(brandDocs.flatMap((brand) => brand.categorySlugs.map((categorySlug) => [brandLookupKey(categorySlug, brand.slug), brand] as const)));
	const storeName = storeSettings.siteName?.trim() || STORE_SETTING_DEFAULTS.siteName;
	return docs.map((doc) => summariseProduct(doc, brandsByCategoryAndSlug, storeName));
}

async function loadFacets(baseFilter: Record<string, unknown>): Promise<ProductListFacets> {
	const gradePipeline: PipelineStage[] = [
		{ $match: baseFilter },
		{ $project: { grades: { $setUnion: [{ $ifNull: ["$variants.gradeSlug", []] }, []] } } },
		{ $unwind: "$grades" },
		{ $group: { _id: "$grades", count: { $sum: 1 } } },
	];
	const [brandRows, gradeRows] = await Promise.all([
		Product.aggregate<{ _id: string; count: number }>([{ $match: baseFilter }, { $group: { _id: "$brandSlug", count: { $sum: 1 } } }]),
		Product.aggregate<{ _id: string; count: number }>(gradePipeline),
	]);
	return {
		brands: Object.fromEntries(brandRows.map((row) => [row._id, row.count])),
		grades: Object.fromEntries(gradeRows.map((row) => [row._id, row.count])),
	};
}

export async function loadProductListPage(params: ProductListParams, options: { withFacets?: boolean } = {}): Promise<ProductListPage> {
	await connectDB();
	const page = Math.max(1, params.page ?? 1);
	const limit = params.limit ?? DEFAULT_LIMIT;
	const baseFilter = await buildBaseFilter(params);
	const refinements = buildRefinementClauses(params);
	const filter = refinements.length > 0 ? { $and: [baseFilter, ...refinements] } : baseFilter;

	const [docs, total, facets] = await Promise.all([
		Product.find(filter)
			.select(PRODUCT_LIST_SELECT)
			.collation(NAME_COLLATION)
			.sort({ name: 1, _id: 1 })
			.skip((page - 1) * limit)
			.limit(limit)
			.lean<ProductLean[]>(),
		Product.countDocuments(filter),
		options.withFacets === false ? Promise.resolve({ brands: {}, grades: {} }) : loadFacets(baseFilter),
	]);
	return { items: await summarise(docs), total, page, limit, categorySlug: params.category ?? null, facets };
}

/** Non-archived product count per category slug (sidebar badges). */
export async function loadProductCategoryCounts(): Promise<Record<string, number>> {
	await connectDB();
	const rows = await Product.aggregate<{ _id: string; count: number }>([{ $match: { isArchived: { $ne: true } } }, { $group: { _id: "$categorySlug", count: { $sum: 1 } } }]);
	return Object.fromEntries(rows.map((row) => [row._id ?? "", row.count]));
}
