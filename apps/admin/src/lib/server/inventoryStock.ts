/**
 * Pure variant-stock definitions shared by the dashboard KPIs, the bell-menu
 * alert summary and Shop Health, so all three agree on what "in stock" and
 * "low stock" mean. DB loaders live in `inventoryStats.ts`.
 *
 * Source of truth is the real variant schema (`packages/db` Product):
 *   - `quantity`         — units on hand (reserved units are already decremented).
 *   - `forceOutOfStock`  — staff "sold out" switch; the storefront treats the
 *                          variant as unavailable while `quantity` is unchanged.
 *
 * A variant is **sellable** when it is not forced out of stock and has at
 * least one unit. It is **low stock** when sellable and `quantity` is at or
 * below the store's `lowStockThreshold` setting (default 2).
 */
import { STORE_SETTING_DEFAULTS } from "@store/shared";

/** Fallback threshold when settings can't be read — the factory default (2). */
export const DEFAULT_LOW_STOCK_THRESHOLD = STORE_SETTING_DEFAULTS.lowStockThreshold;

/** Clamp a raw setting to a usable whole-number threshold. */
export function normalizeLowStockThreshold(raw: unknown): number {
	const value = typeof raw === "number" ? raw : Number(raw);
	if (!Number.isFinite(value) || value < 0) {
		return DEFAULT_LOW_STOCK_THRESHOLD;
	}
	return Math.floor(value);
}

/** `$$variant`-scoped expressions (use inside `$filter` / `$map` with `as: "variant"`). */
const VARIANT_QUANTITY = { $ifNull: ["$$variant.quantity", 0] };
export const VARIANT_SELLABLE_EXPR = {
	$and: [{ $ne: ["$$variant.forceOutOfStock", true] }, { $gt: [VARIANT_QUANTITY, 0] }],
};

export function variantLowStockExpr(threshold: number) {
	return { $and: [VARIANT_SELLABLE_EXPR, { $lte: [VARIANT_QUANTITY, threshold] }] };
}

export interface VariantStockSummary {
	/** Non-archived products (the "models listed" KPI). */
	modelsListed: number;
	/** Total sellable units across sellable variants. */
	unitsInStock: number;
	/** Variants with at least one sellable unit. */
	variantsInStock: number;
	/** Sellable variants at or below the threshold. */
	lowStockVariants: number;
	/** Variants forced out of stock or at zero units. */
	outOfStockVariants: number;
}

/** Pure pipeline builder — exported for tests. */
export function variantStockSummaryPipeline(threshold: number): Record<string, unknown>[] {
	const variants = { $ifNull: ["$variants", []] };
	return [
		{ $match: { isArchived: { $ne: true } } },
		{
			$project: {
				sellable: { $filter: { input: variants, as: "variant", cond: VARIANT_SELLABLE_EXPR } },
				variantCount: { $size: variants },
				lowStock: {
					$size: { $filter: { input: variants, as: "variant", cond: variantLowStockExpr(threshold) } },
				},
			},
		},
		{
			$group: {
				_id: null,
				modelsListed: { $sum: 1 },
				unitsInStock: { $sum: { $sum: { $map: { input: "$sellable", as: "variant", in: VARIANT_QUANTITY } } } },
				variantsInStock: { $sum: { $size: "$sellable" } },
				lowStockVariants: { $sum: "$lowStock" },
				outOfStockVariants: { $sum: { $subtract: ["$variantCount", { $size: "$sellable" }] } },
			},
		},
	];
}

export const EMPTY_VARIANT_STOCK_SUMMARY: VariantStockSummary = { modelsListed: 0, unitsInStock: 0, variantsInStock: 0, lowStockVariants: 0, outOfStockVariants: 0 };

/** Plain-JS twin of the aggregation — used by tests and in-memory callers. */
export function summarizeVariantStock(
	products: ReadonlyArray<{ isArchived?: boolean; variants?: ReadonlyArray<{ quantity?: number; forceOutOfStock?: boolean }> }>,
	threshold: number,
): VariantStockSummary {
	const summary = { ...EMPTY_VARIANT_STOCK_SUMMARY };
	for (const product of products) {
		if (product.isArchived) continue;
		summary.modelsListed += 1;
		for (const variant of product.variants ?? []) {
			const quantity = variant.quantity ?? 0;
			const sellable = variant.forceOutOfStock !== true && quantity > 0;
			if (!sellable) {
				summary.outOfStockVariants += 1;
				continue;
			}
			summary.variantsInStock += 1;
			summary.unitsInStock += quantity;
			if (quantity <= threshold) summary.lowStockVariants += 1;
		}
	}
	return summary;
}
