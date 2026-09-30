import { describe, expect, it } from "vitest";

import { buildImportPreview, importRowSet, parseVariantImport, variantImportTemplate, type CurrentVariantState } from "./variantImport";

const V1 = "a".repeat(24);
const V2 = "b".repeat(24);
const P1 = "c".repeat(24);

const current = new Map<string, CurrentVariantState>([
	[V1, { productId: P1, productName: "iPhone 13", variantId: V1, variantLabel: "A · 128GB", priceRupees: 150000, quantity: 3, forceOutOfStock: false }],
	[V2, { productId: P1, productName: "iPhone 13", variantId: V2, variantLabel: "B · 128GB", priceRupees: 130000, quantity: 0, forceOutOfStock: true }],
]);

describe("parseVariantImport", () => {
	it("requires the variant_id column and an editable column", () => {
		expect(parseVariantImport("price_rupees\n1").fileError).toMatch(/variant_id/);
		expect(parseVariantImport(`variant_id,notes\n${V1},x`).fileError).toMatch(/at least one/);
		expect(parseVariantImport("variant_id,quantity\n").fileError).toMatch(/no data rows/);
	});

	it("parses values, treats blanks as unchanged and reports row errors", () => {
		const parsed = parseVariantImport(
			[`variant_id,price_rupees,quantity,force_out_of_stock`, `${V1},"155,000",5,`, `${V2},,,no`, `bad-id,1,1,true`, `${V1},1,1,maybe`, `,,,`].join("\r\n"),
		);
		expect(parsed.intents).toEqual([
			{ line: 2, variantId: V1, priceRupees: 155000, quantity: 5 },
			{ line: 3, variantId: V2, forceOutOfStock: false },
		]);
		expect(parsed.errors.map((error) => error.line)).toEqual([4, 5, 5]);
		expect(parsed.errors[1].message).toMatch(/Duplicate/);
	});

	it("rejects negative / fractional numbers", () => {
		const parsed = parseVariantImport(`variant_id,price_rupees,quantity\n${V1},-5,1.5`);
		expect(parsed.intents).toEqual([]);
		expect(parsed.errors).toHaveLength(2);
	});
});

describe("buildImportPreview", () => {
	it("diffs against current stock and flags unknown / mismatched rows", () => {
		const parsed = parseVariantImport(
			[`variant_id,product_id,price_rupees,quantity,force_out_of_stock`, `${V1},${P1},150000,5,false`, `${V2},${"d".repeat(24)},1,1,true`, `${"e".repeat(24)},,1,1,`].join("\n"),
		);
		const preview = buildImportPreview(parsed, current);
		expect(preview.summary).toEqual({ changes: 1, unchanged: 0, errors: 2 });
		expect(preview.rows[0]).toMatchObject({ status: "change", expectedQuantity: 3, changes: [{ field: "quantity", from: 3, to: 5 }] });
		expect(preview.rows[1].errors[0]).toMatch(/product_id/);
		expect(preview.rows[2].errors[0]).toMatch(/No variant/);
	});

	it("marks rows with no effective change as unchanged", () => {
		const preview = buildImportPreview(parseVariantImport(`variant_id,price_rupees\n${V1},150000`), current);
		expect(preview.rows[0].status).toBe("unchanged");
	});
});

describe("importRowSet", () => {
	it("builds a positional $set and stamps restockedAt only when units increase", () => {
		const now = new Date("2026-09-30T00:00:00.000Z");
		expect(
			importRowSet(
				{
					line: 2,
					variantId: V1,
					status: "change",
					errors: [],
					changes: [
						{ field: "quantity", from: 3, to: 5 },
						{ field: "priceRupees", from: 1, to: 2 },
					],
				},
				now,
			),
		).toEqual({ "variants.$.quantity": 5, "variants.$.restockedAt": now, "variants.$.priceRupees": 2 });
		expect(importRowSet({ line: 2, variantId: V1, status: "change", errors: [], changes: [{ field: "quantity", from: 3, to: 1 }] }, now)).toEqual({ "variants.$.quantity": 1 });
	});

	it("offers a header template", () => {
		expect(variantImportTemplate()).toBe("variant_id,product_id,product_name,variant,price_rupees,quantity,force_out_of_stock\r\n");
	});
});
