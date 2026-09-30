import { describe, expect, it } from "vitest";

import { resolveCartLineOfferId, validateSubmittedCatalogOfferLock } from "./cartOfferLock";
import type { ActiveOffer, EvaluatableItem } from "./offerEvaluator";

const item: EvaluatableItem = {
	id: "p1:v1",
	productId: "p1",
	variantId: "v1",
	categorySlug: "phones",
	brandSlug: "apple",
	gradeSlug: "a",
	price: 50_000,
	quantity: 1,
	attributes: {},
};

const deal = (overrides: Partial<ActiveOffer> = {}): ActiveOffer => ({
	id: "deal",
	title: "Phone deal",
	conditions: [{ type: "categories", operator: "in", value: ["phones"] }],
	action: { type: "percentage_discount", value: 10, target: "matched_items" },
	schedule: {},
	isStackable: false,
	allowLoyaltyPoints: false,
	...overrides,
});

const context = { cartTotal: 50_000 };

describe("resolveCartLineOfferId", () => {
	it("prefers the lock object, falls back to the legacy id, ignores blanks", () => {
		expect(resolveCartLineOfferId({ appliedOffer: { id: "a", title: "", lockedAt: "" }, appliedOfferId: "b" })).toBe("a");
		expect(resolveCartLineOfferId({ appliedOfferId: "b" })).toBe("b");
		expect(resolveCartLineOfferId({ appliedOfferId: "" })).toBeUndefined();
		expect(resolveCartLineOfferId({})).toBeUndefined();
	});
});

describe("validateSubmittedCatalogOfferLock", () => {
	it("accepts a live, matching catalog deal", () => {
		expect(validateSubmittedCatalogOfferLock("deal", item, deal(), context)).toBeNull();
	});

	it("rejects missing, ended and exhausted offers", () => {
		expect(validateSubmittedCatalogOfferLock("deal", item, undefined, context)).toMatch(/not found/);
		expect(validateSubmittedCatalogOfferLock("deal", item, deal({ schedule: { endDate: new Date("2000-01-01") } }), context)).toMatch(/no longer available/);
		expect(validateSubmittedCatalogOfferLock("deal", item, deal({ usageLimit: 2, usageCount: 2 }), context)).toMatch(/no longer available/);
	});

	it("rejects checkout-only offers and scope mismatches", () => {
		const checkoutOnly = deal({ conditions: [{ type: "cart_total", operator: "gte", value: 1 }] });
		expect(validateSubmittedCatalogOfferLock("deal", item, checkoutOnly, context)).toMatch(/not valid for this product/);
		expect(validateSubmittedCatalogOfferLock("deal", { ...item, categorySlug: "tablets" }, deal(), context)).toMatch(/does not match/);
	});
});
