import { describe, expect, it } from "vitest";

import type { OfferCondition } from "./offerTypes";
import {
	extractOfferScenarios,
	findOfferCatalogScopeConflict,
	hasValidCatalogDealScope,
	normalizeCatalogOfferAction,
	normalizeOfferConstraintsForScope,
	validateCatalogOfferAction,
	validateCatalogOfferConditions,
	validateCatalogOfferRules,
	validateOfferActionValue,
} from "./offerScope";

const phones: OfferCondition = { type: "categories", operator: "in", value: ["phones"] };
const apple: OfferCondition = { type: "brands", operator: "in", value: ["apple"] };
const cartTotal: OfferCondition = { type: "cart_total", operator: "gte", value: 10_000 };

describe("validateOfferActionValue", () => {
	it("accepts percentages in (0, 100]", () => {
		expect(validateOfferActionValue({ type: "percentage_discount", value: 100 })).toBeNull();
		expect(validateOfferActionValue({ type: "percentage_discount", value: 0.5 })).toBeNull();
	});

	it("rejects 0, negative, >100 and non-numeric percentages", () => {
		for (const value of [0, -1, 100.01, 150, Number.NaN]) {
			expect(validateOfferActionValue({ type: "percentage_discount", value })).toMatch(/Percentage/);
		}
	});

	it("requires a positive fixed amount and ignores other action types", () => {
		expect(validateOfferActionValue({ type: "fixed_amount_discount", value: 0 })).toMatch(/Fixed/);
		expect(validateOfferActionValue({ type: "fixed_amount_discount", value: 1 })).toBeNull();
		expect(validateOfferActionValue({ type: "free_shipping", value: 0 })).toBeNull();
	});
});

describe("catalog scope", () => {
	it("extracts OR scenarios or wraps flat catalog conditions", () => {
		const scenario: OfferCondition = { type: "group", operator: "and", value: [phones] };
		expect(extractOfferScenarios([{ type: "group", operator: "or", value: [scenario] }])).toEqual([scenario]);
		expect(extractOfferScenarios([phones, cartTotal])).toEqual([{ type: "group", operator: "and", value: [phones] }]);
		expect(extractOfferScenarios([cartTotal])).toEqual([]);
	});

	it("needs a category or product per scenario — brand alone is not enough", () => {
		expect(hasValidCatalogDealScope([phones])).toBe(true);
		expect(hasValidCatalogDealScope([{ type: "products", operator: "in", value: ["p1"] }])).toBe(true);
		expect(hasValidCatalogDealScope([apple])).toBe(false);
		expect(hasValidCatalogDealScope([])).toBe(false);
		expect(hasValidCatalogDealScope([cartTotal])).toBe(false);
	});

	it("validates conditions with user-facing messages", () => {
		expect(validateCatalogOfferConditions([cartTotal])).toBeNull();
		expect(validateCatalogOfferConditions([])).toMatch(/storewide/);
		expect(validateCatalogOfferConditions([apple])).toMatch(/category or a specific product/);
		expect(validateCatalogOfferConditions([phones])).toBeNull();
	});

	it("restricts catalog deals to matched-item % / fixed discounts", () => {
		expect(validateCatalogOfferAction([phones], { type: "free_shipping", value: 0, target: "matched_items" })).toMatch(/percentage or fixed/);
		expect(validateCatalogOfferAction([phones], { type: "percentage_discount", value: 10, target: "cart_total" })).toMatch(/matched items/);
		expect(validateCatalogOfferAction([cartTotal], { type: "free_shipping", value: 0, target: "cart_total" })).toBeNull();
	});

	it("validateCatalogOfferRules checks value bounds before scope", () => {
		expect(validateCatalogOfferRules([cartTotal], { type: "percentage_discount", value: 120, target: "cart_total" })).toMatch(/Percentage/);
		expect(validateCatalogOfferRules([phones], { type: "percentage_discount", value: 20, target: "matched_items" })).toBeNull();
	});

	it("normalizes legacy catalog actions", () => {
		expect(normalizeCatalogOfferAction({ type: "percentage_discount", value: 5, target: "cart_total" })).toEqual({
			type: "percentage_discount",
			value: 5,
			target: "matched_items",
		});
		expect(normalizeCatalogOfferAction({ type: "free_shipping", value: 0, target: "cart_total" })).toEqual({
			type: "percentage_discount",
			value: 10,
			target: "matched_items",
		});
	});

	it("forces allowLoyaltyPoints off for catalog deals only", () => {
		const constraints = { allowLoyaltyPoints: true, isStackable: false, usageCount: 0 };
		expect(normalizeOfferConstraintsForScope([phones], constraints).allowLoyaltyPoints).toBe(false);
		expect(normalizeOfferConstraintsForScope([cartTotal], constraints).allowLoyaltyPoints).toBe(true);
	});
});

describe("findOfferCatalogScopeConflict", () => {
	const products = [
		{ id: "p1", name: "iPhone", categorySlug: "phones", brandSlug: "apple", variants: [{ gradeSlug: "a", attributes: {} }] },
		{ id: "p2", name: "Galaxy", categorySlug: "phones", brandSlug: "samsung", variants: [{ gradeSlug: "b", attributes: {} }] },
	];

	it("detects a product covered by both a parent (category) and a child (product) scope", () => {
		const conflict = findOfferCatalogScopeConflict([{ type: "products", operator: "in", value: ["p2"] }], [{ id: "x", title: "Phones sale", conditions: [phones] }], products);
		expect(conflict).toEqual({ conflictingOfferId: "x", conflictingOfferTitle: "Phones sale", productId: "p2", productName: "Galaxy" });
	});

	it("returns null for disjoint scopes, self-exclusion and checkout-only candidates", () => {
		const applePhones: OfferCondition[] = [phones, apple];
		const samsungPhones: OfferCondition[] = [phones, { type: "brands", operator: "in", value: ["samsung"] }];
		expect(findOfferCatalogScopeConflict(applePhones, [{ id: "x", title: "S", conditions: samsungPhones }], products)).toBeNull();
		expect(findOfferCatalogScopeConflict(applePhones, [{ id: "self", title: "A", conditions: applePhones }], products, "self")).toBeNull();
		expect(findOfferCatalogScopeConflict([cartTotal], [{ id: "x", title: "P", conditions: [phones] }], products)).toBeNull();
	});
});
