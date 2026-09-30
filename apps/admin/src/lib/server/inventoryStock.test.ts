import { describe, expect, it } from "vitest";

import { DEFAULT_LOW_STOCK_THRESHOLD, normalizeLowStockThreshold, summarizeVariantStock, variantStockSummaryPipeline } from "./inventoryStock";

describe("normalizeLowStockThreshold", () => {
	it("falls back to the factory default (2) for junk", () => {
		expect(DEFAULT_LOW_STOCK_THRESHOLD).toBe(2);
		expect(normalizeLowStockThreshold(undefined)).toBe(2);
		expect(normalizeLowStockThreshold(-1)).toBe(2);
		expect(normalizeLowStockThreshold("abc")).toBe(2);
	});

	it("floors valid values", () => {
		expect(normalizeLowStockThreshold(4.7)).toBe(4);
		expect(normalizeLowStockThreshold(0)).toBe(0);
	});
});

describe("summarizeVariantStock", () => {
	it("uses quantity + forceOutOfStock (not legacy isInStock/stockCount)", () => {
		const summary = summarizeVariantStock(
			[
				{
					variants: [{ quantity: 5 }, { quantity: 2 }, { quantity: 1, forceOutOfStock: true }, { quantity: 0 }],
				},
				{ isArchived: true, variants: [{ quantity: 9 }] },
				{ variants: [{ quantity: 1 }] },
			],
			2,
		);
		expect(summary).toEqual({ modelsListed: 2, unitsInStock: 8, variantsInStock: 3, lowStockVariants: 2, outOfStockVariants: 2 });
	});
});

describe("variantStockSummaryPipeline", () => {
	it("references the real variant fields", () => {
		const json = JSON.stringify(variantStockSummaryPipeline(3));
		expect(json).toContain("$$variant.quantity");
		expect(json).toContain("$$variant.forceOutOfStock");
		expect(json).not.toContain("isInStock");
		expect(json).not.toContain("stockCount");
	});
});
