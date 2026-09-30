import type { PipelineStage } from "mongoose";
import type { IntentSurfaceComboStats, IntentSurfaceKey } from "@store/shared";
import { INTENT_SURFACE_ELIGIBILITY } from "@store/shared";

import { connectDB } from "./connection";
import { Brand } from "./models/Brand";
import { Category } from "./models/Category";
import { Product } from "./models/Product";

const PUBLIC_PRODUCT_FILTER = {
	isActive: true,
	isArchived: { $ne: true },
	"variants.0": { $exists: true },
} as const;

const IN_STOCK_VARIANT_MATCH = {
	"variants.quantity": { $gt: 0 },
	$or: [{ "variants.forceOutOfStock": { $exists: false } }, { "variants.forceOutOfStock": { $ne: true } }],
};

async function buildVisibilityMatch(): Promise<Record<string, unknown>> {
	const [categories, hiddenBrands] = await Promise.all([
		Category.find({ isActive: true }).select("slug").lean<Array<{ slug: string }>>(),
		Brand.find({ isActive: false }).select("slug categorySlugs").lean<Array<{ slug: string; categorySlugs: string[] }>>(),
	]);
	const match: Record<string, unknown> = { ...PUBLIC_PRODUCT_FILTER };
	const andClauses: Record<string, unknown>[] = [{ categorySlug: { $in: categories.map((category) => category.slug) } }];
	const hiddenPairs = hiddenBrands.flatMap((brand) =>
		(brand.categorySlugs ?? []).map((categorySlug) => ({
			categorySlug,
			brandSlug: brand.slug,
		})),
	);
	if (hiddenPairs.length > 0) {
		andClauses.push({
			$nor: hiddenPairs.map((pair) => ({
				categorySlug: pair.categorySlug,
				brandSlug: pair.brandSlug,
			})),
		});
	}
	match.$and = andClauses;
	return match;
}

function mapComboRow(row: {
	_id: { categorySlug: string; brandSlug: string; gradeSlug: string };
	productCount: number;
	inStockVariantCount: number;
	minPriceRupees?: number;
	maxPriceRupees?: number;
}): IntentSurfaceComboStats {
	return {
		categorySlug: row._id.categorySlug,
		brandSlug: row._id.brandSlug,
		gradeSlug: row._id.gradeSlug,
		productCount: row.productCount,
		inStockVariantCount: row.inStockVariantCount,
		minPriceRupees: row.minPriceRupees,
		maxPriceRupees: row.maxPriceRupees,
	};
}

const COMBO_GROUP_PIPELINE: PipelineStage[] = [
	{ $unwind: "$variants" },
	{ $match: IN_STOCK_VARIANT_MATCH },
	{
		$group: {
			_id: {
				categorySlug: "$categorySlug",
				brandSlug: "$brandSlug",
				gradeSlug: "$variants.gradeSlug",
				productId: "$_id",
			},
			variantCount: { $sum: 1 },
			minPriceRupees: { $min: "$variants.priceRupees" },
			maxPriceRupees: { $max: "$variants.priceRupees" },
		},
	},
	{
		$group: {
			_id: {
				categorySlug: "$_id.categorySlug",
				brandSlug: "$_id.brandSlug",
				gradeSlug: "$_id.gradeSlug",
			},
			productCount: { $sum: 1 },
			// Sum of per-product variant counts (was `$sum: 1`, which counted
			// products twice and made the ≥3-variant gate a ≥3-product gate).
			inStockVariantCount: { $sum: "$variantCount" },
			minPriceRupees: { $min: "$minPriceRupees" },
			maxPriceRupees: { $max: "$maxPriceRupees" },
		},
	},
];

export async function aggregateIntentSurfaceComboStats(key: IntentSurfaceKey): Promise<IntentSurfaceComboStats | null> {
	await connectDB();
	const visibilityMatch = await buildVisibilityMatch();
	const rows = await Product.aggregate<{
		_id: { categorySlug: string; brandSlug: string; gradeSlug: string };
		productCount: number;
		inStockVariantCount: number;
		minPriceRupees?: number;
		maxPriceRupees?: number;
	}>([
		{
			$match: {
				...visibilityMatch,
				categorySlug: key.categorySlug,
				brandSlug: key.brandSlug,
			},
		},
		...COMBO_GROUP_PIPELINE,
		{ $match: { "_id.gradeSlug": key.gradeSlug } },
		{ $limit: 1 },
	]);

	const row = rows[0];
	if (!row) {
		return {
			categorySlug: key.categorySlug,
			brandSlug: key.brandSlug,
			gradeSlug: key.gradeSlug,
			productCount: 0,
			inStockVariantCount: 0,
		};
	}
	return mapComboRow(row);
}

export async function listEligibleIntentSurfaceCombos(): Promise<IntentSurfaceComboStats[]> {
	await connectDB();
	const visibilityMatch = await buildVisibilityMatch();
	const rows = await Product.aggregate<{
		_id: { categorySlug: string; brandSlug: string; gradeSlug: string };
		productCount: number;
		inStockVariantCount: number;
		minPriceRupees?: number;
		maxPriceRupees?: number;
	}>([
		{ $match: visibilityMatch },
		...COMBO_GROUP_PIPELINE,
		{
			$match: {
				productCount: { $gte: INTENT_SURFACE_ELIGIBILITY.minProducts },
				inStockVariantCount: { $gte: INTENT_SURFACE_ELIGIBILITY.minInStockVariants },
			},
		},
		{ $sort: { inStockVariantCount: -1, productCount: -1 } },
	]);

	return rows.map(mapComboRow);
}

/* ───────────── Single-facet surfaces (brand-only / grade-only) ───────────── */

export type FacetSurfaceKind = "brand" | "grade";

export interface FacetSurfaceStatsRow {
	kind: FacetSurfaceKind;
	categorySlug: string;
	brandSlug?: string;
	gradeSlug?: string;
	productCount: number;
	inStockVariantCount: number;
	minPriceRupees?: number;
	maxPriceRupees?: number;
	/** Newest product `updatedAt` in the facet (sitemap `lastmod`). */
	lastModified?: Date;
}

interface FacetAggregateRow {
	_id: { categorySlug: string; facet: string };
	productCount: number;
	inStockVariantCount: number;
	minPriceRupees?: number;
	maxPriceRupees?: number;
	lastModified?: Date;
}

function facetPipeline(kind: FacetSurfaceKind): PipelineStage[] {
	const facetField = kind === "brand" ? "$brandSlug" : "$variants.gradeSlug";
	return [
		{ $unwind: "$variants" },
		{ $match: IN_STOCK_VARIANT_MATCH },
		{
			$group: {
				_id: { categorySlug: "$categorySlug", facet: facetField, productId: "$_id" },
				variantCount: { $sum: 1 },
				minPriceRupees: { $min: "$variants.priceRupees" },
				maxPriceRupees: { $max: "$variants.priceRupees" },
				updatedAt: { $max: "$updatedAt" },
			},
		},
		{
			$group: {
				_id: { categorySlug: "$_id.categorySlug", facet: "$_id.facet" },
				productCount: { $sum: 1 },
				inStockVariantCount: { $sum: "$variantCount" },
				minPriceRupees: { $min: "$minPriceRupees" },
				maxPriceRupees: { $max: "$maxPriceRupees" },
				lastModified: { $max: "$updatedAt" },
			},
		},
	];
}

function mapFacetRow(kind: FacetSurfaceKind, row: FacetAggregateRow): FacetSurfaceStatsRow {
	return {
		kind,
		categorySlug: row._id.categorySlug,
		...(kind === "brand" ? { brandSlug: row._id.facet } : { gradeSlug: row._id.facet }),
		productCount: row.productCount,
		inStockVariantCount: row.inStockVariantCount,
		minPriceRupees: row.minPriceRupees,
		maxPriceRupees: row.maxPriceRupees,
		lastModified: row.lastModified,
	};
}

/** Live stats for one brand-only or grade-only listing surface (zeroes when empty). */
export async function aggregateFacetSurfaceStats(input: { categorySlug: string; brandSlug?: string; gradeSlug?: string }): Promise<FacetSurfaceStatsRow> {
	const kind: FacetSurfaceKind = input.brandSlug ? "brand" : "grade";
	const facet = (input.brandSlug ?? input.gradeSlug ?? "").toLowerCase();
	const empty: FacetSurfaceStatsRow = {
		kind,
		categorySlug: input.categorySlug,
		...(kind === "brand" ? { brandSlug: facet } : { gradeSlug: facet }),
		productCount: 0,
		inStockVariantCount: 0,
	};
	if (!facet) {
		return empty;
	}
	await connectDB();
	const visibilityMatch = await buildVisibilityMatch();
	const preMatch: Record<string, unknown> = { ...visibilityMatch, categorySlug: input.categorySlug };
	if (kind === "brand") {
		preMatch.brandSlug = facet;
	} else {
		preMatch["variants.gradeSlug"] = facet;
	}
	const rows = await Product.aggregate<FacetAggregateRow>([{ $match: preMatch }, ...facetPipeline(kind), { $match: { "_id.facet": facet } }, { $limit: 1 }]);
	return rows[0] ? mapFacetRow(kind, rows[0]) : empty;
}

/** Every brand-only and grade-only surface that clears the eligibility bar (sitemap). */
export async function listEligibleFacetSurfaces(): Promise<FacetSurfaceStatsRow[]> {
	await connectDB();
	const visibilityMatch = await buildVisibilityMatch();
	const eligibility = {
		productCount: { $gte: INTENT_SURFACE_ELIGIBILITY.minProducts },
		inStockVariantCount: { $gte: INTENT_SURFACE_ELIGIBILITY.minInStockVariants },
	};
	const [brandRows, gradeRows] = await Promise.all(
		(["brand", "grade"] as const).map((kind) =>
			Product.aggregate<FacetAggregateRow>([{ $match: visibilityMatch }, ...facetPipeline(kind), { $match: eligibility }, { $sort: { inStockVariantCount: -1 } }]),
		),
	);
	return [...brandRows!.map((row) => mapFacetRow("brand", row)), ...gradeRows!.map((row) => mapFacetRow("grade", row))];
}
