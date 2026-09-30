/**
 * DB loaders for the shared variant-stock figures (see `inventoryStock.ts`).
 */
import { getStoreSettings, Product } from "@store/db";

import { DEFAULT_LOW_STOCK_THRESHOLD, EMPTY_VARIANT_STOCK_SUMMARY, normalizeLowStockThreshold, variantStockSummaryPipeline, type VariantStockSummary } from "./inventoryStock";

export { DEFAULT_LOW_STOCK_THRESHOLD, type VariantStockSummary } from "./inventoryStock";

/** Store `lowStockThreshold`, never throwing (a settings hiccup must not hide alerts). */
export async function resolveLowStockThreshold(): Promise<number> {
	try {
		const settings = await getStoreSettings();
		return normalizeLowStockThreshold(settings?.lowStockThreshold);
	} catch {
		return DEFAULT_LOW_STOCK_THRESHOLD;
	}
}

export async function loadVariantStockSummary(threshold: number): Promise<VariantStockSummary> {
	const rows = await Product.aggregate<VariantStockSummary & { _id: null }>(variantStockSummaryPipeline(threshold) as never[]);
	const row = rows[0];
	if (!row) {
		return EMPTY_VARIANT_STOCK_SUMMARY;
	}
	return {
		modelsListed: row.modelsListed ?? 0,
		unitsInStock: row.unitsInStock ?? 0,
		variantsInStock: row.variantsInStock ?? 0,
		lowStockVariants: row.lowStockVariants ?? 0,
		outOfStockVariants: row.outOfStockVariants ?? 0,
	};
}
