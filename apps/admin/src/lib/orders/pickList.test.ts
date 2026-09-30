import { describe, expect, it } from "vitest";

import { aggregatePickList, codAmountToCollect, parsePrintIds, serialSlots } from "./pickList";

describe("aggregatePickList", () => {
	it("sums quantities per product + variant across orders", () => {
		const rows = aggregatePickList([
			{
				orderNumber: "IM-2026-0001",
				items: [
					{ productId: "p1", variantId: "v1", productName: "iPhone 13", variantSummary: "128GB · Blue", quantity: 1 },
					{ productId: "p2", variantId: "v9", productName: "Galaxy S22", variantSummary: "256GB", quantity: 2 },
				],
			},
			{ orderNumber: "IM-2026-0002", items: [{ productId: "p1", variantId: "v1", productName: "iPhone 13", variantSummary: "128GB · Blue", quantity: 2 }] },
		]);
		expect(rows.map((row) => [row.productName, row.quantity, row.orderNumbers])).toEqual([
			["Galaxy S22", 2, ["IM-2026-0001"]],
			["iPhone 13", 3, ["IM-2026-0001", "IM-2026-0002"]],
		]);
	});
});

describe("serialSlots", () => {
	it("fills captured serials and leaves blanks for the rest", () => {
		expect(serialSlots({ quantity: 3, serials: ["111", " "] })).toEqual(["111", null, null]);
		expect(serialSlots({ quantity: 0 })).toEqual([]);
	});
});

describe("codAmountToCollect", () => {
	it("nets payments already received and ignores non-COD", () => {
		expect(codAmountToCollect({ payment: "cod", totals: { totalRupees: 50_000 }, payments: [{ amount: 10_000 }] })).toBe(40_000);
		expect(codAmountToCollect({ payment: "cod", totals: { totalRupees: 5_000 }, payments: [{ amount: 9_000 }] })).toBe(0);
		expect(codAmountToCollect({ payment: "bank-transfer", totals: { totalRupees: 5_000 } })).toBe(0);
	});
});

describe("parsePrintIds", () => {
	it("dedupes, validates and caps", () => {
		const valid = (id: string) => id.length === 3;
		expect(parsePrintIds("abc,abc,toolong,def, ghi", valid, 2)).toEqual(["abc", "def"]);
		expect(parsePrintIds(undefined, valid, 5)).toEqual([]);
	});
});
