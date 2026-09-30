import { describe, expect, it } from "vitest";

import type { ActiveOffer, EvaluatableItem } from "./offerEvaluator";
import {
	cartMatchesOffer,
	getMatchedCartItems,
	getStorefrontItemOffers,
	hasItemScopeConditions,
	isCheckoutNoticeOffer,
	isCheckoutOnlyOffer,
	isStorewideOffer,
	itemMatchesOfferConditions,
	itemMatchesStorefrontScope,
	matchesCondition,
} from "./offerMatching";
import type { OfferCondition } from "./offerTypes";

const item = (overrides: Partial<EvaluatableItem> = {}): EvaluatableItem => ({
	id: "p1:v1",
	productId: "p1",
	variantId: "v1",
	categorySlug: "phones",
	brandSlug: "apple",
	gradeSlug: "a",
	price: 100_000,
	quantity: 1,
	attributes: { storage: "256GB", colours: ["black", "blue"] },
	...overrides,
});

const offer = (conditions: OfferCondition[], overrides: Partial<ActiveOffer> = {}): ActiveOffer => ({
	id: "o1",
	title: "Offer",
	conditions,
	action: { type: "percentage_discount", value: 10, target: "matched_items" },
	schedule: {},
	isStackable: false,
	allowLoyaltyPoints: true,
	...overrides,
});

const ctx = { cartTotal: 100_000 };

describe("matchesCondition", () => {
	it("handles in / not_in with arrays and scalars", () => {
		expect(matchesCondition(item(), { type: "brands", operator: "in", value: ["apple", "samsung"] }, ctx)).toBe(true);
		expect(matchesCondition(item(), { type: "brands", operator: "not_in", value: ["apple"] }, ctx)).toBe(false);
		expect(matchesCondition(item(), { type: "grades", operator: "in", value: "a" }, ctx)).toBe(true);
		expect(matchesCondition(item(), { type: "grades", operator: "not_in", value: "b" }, ctx)).toBe(true);
	});

	it("treats price_range between as inclusive at both ends", () => {
		const between = (min: number, max: number): OfferCondition => ({ type: "price_range", operator: "between", value: [min, max] });
		expect(matchesCondition(item(), between(100_000, 200_000), ctx)).toBe(true);
		expect(matchesCondition(item(), between(50_000, 100_000), ctx)).toBe(true);
		expect(matchesCondition(item(), between(100_001, 200_000), ctx)).toBe(false);
		expect(matchesCondition(item(), { type: "price_range", operator: "between", value: [1] }, ctx)).toBe(false);
	});

	it("reads cart_total and min_quantity with gte / lte", () => {
		expect(matchesCondition(item(), { type: "cart_total", operator: "gte", value: 100_000 }, ctx)).toBe(true);
		expect(matchesCondition(item(), { type: "cart_total", operator: "lte", value: 99_999 }, ctx)).toBe(false);
		expect(matchesCondition(item({ quantity: 3 }), { type: "min_quantity", operator: "gte", value: "3" }, ctx)).toBe(true);
	});

	it("requires a payment method in context for payment_method rules", () => {
		const rule: OfferCondition = { type: "payment_method", operator: "in", value: ["cod"] };
		expect(matchesCondition(item(), rule, ctx)).toBe(false);
		expect(matchesCondition(item(), rule, { ...ctx, paymentMethod: "cod" })).toBe(true);
	});

	it("matches attribute scalars and multi-value arrays", () => {
		expect(matchesCondition(item(), { type: "attributes", operator: "in", value: { slug: "storage", value: "256GB" } }, ctx)).toBe(true);
		expect(matchesCondition(item(), { type: "attributes", operator: "in", value: { slug: "colours", value: "blue" } }, ctx)).toBe(true);
		expect(matchesCondition(item(), { type: "attributes", operator: "in", value: { slug: "storage", value: "128GB" } }, ctx)).toBe(false);
		expect(matchesCondition(item(), { type: "attributes", operator: "in", value: "junk" }, ctx)).toBe(false);
	});

	it("evaluates and / or groups and rejects empty groups", () => {
		const apple: OfferCondition = { type: "brands", operator: "in", value: ["apple"] };
		const tablets: OfferCondition = { type: "categories", operator: "in", value: ["tablets"] };
		expect(matchesCondition(item(), { type: "group", operator: "or", value: [apple, tablets] }, ctx)).toBe(true);
		expect(matchesCondition(item(), { type: "group", operator: "and", value: [apple, tablets] }, ctx)).toBe(false);
		expect(matchesCondition(item(), { type: "group", operator: "and", value: [] }, ctx)).toBe(false);
	});
});

describe("offer classification", () => {
	it("distinguishes storewide, checkout-only and item-scoped offers", () => {
		expect(isStorewideOffer(offer([]))).toBe(true);
		expect(isCheckoutOnlyOffer(offer([]))).toBe(false);
		expect(isCheckoutOnlyOffer(offer([{ type: "cart_total", operator: "gte", value: 1 }]))).toBe(true);
		expect(isCheckoutOnlyOffer(offer([{ type: "group", operator: "and", value: [{ type: "payment_method", operator: "in", value: ["cod"] }] }]))).toBe(true);
		expect(isCheckoutOnlyOffer(offer([{ type: "brands", operator: "in", value: ["apple"] }]))).toBe(false);
		expect(hasItemScopeConditions(offer([{ type: "cart_total", operator: "gte", value: 1 }]))).toBe(false);
		expect(hasItemScopeConditions(offer([{ type: "brands", operator: "in", value: ["apple"] }]))).toBe(true);
	});

	it("only shows eligible checkout-only offers as notices", () => {
		const notice = offer([{ type: "cart_total", operator: "gte", value: 1 }]);
		expect(isCheckoutNoticeOffer(notice)).toBe(true);
		expect(isCheckoutNoticeOffer({ ...notice, usageLimit: 1, usageCount: 1 })).toBe(false);
	});
});

describe("storefront scope vs checkout match", () => {
	const scenarioOffer = offer([
		{
			type: "group",
			operator: "or",
			value: [
				{
					type: "group",
					operator: "and",
					value: [
						{ type: "categories", operator: "in", value: ["phones"] },
						{ type: "brands", operator: "in", value: ["apple"] },
					],
				},
				{ type: "group", operator: "and", value: [{ type: "categories", operator: "in", value: ["tablets"] }] },
			],
		},
		{ type: "min_quantity", operator: "gte", value: 2 },
	]);

	it("storefront scope ignores quantity rules; checkout match enforces them", () => {
		expect(itemMatchesStorefrontScope(item(), scenarioOffer, ctx)).toBe(true);
		expect(itemMatchesOfferConditions(item(), scenarioOffer, ctx)).toBe(false);
		expect(itemMatchesOfferConditions(item({ quantity: 2 }), scenarioOffer, ctx)).toBe(true);
	});

	it("matches any OR scenario", () => {
		expect(itemMatchesStorefrontScope(item({ categorySlug: "tablets", brandSlug: "samsung" }), scenarioOffer, ctx)).toBe(true);
		expect(itemMatchesStorefrontScope(item({ brandSlug: "samsung" }), scenarioOffer, ctx)).toBe(false);
	});

	it("storefront scope is false for offers with only checkout conditions", () => {
		expect(itemMatchesStorefrontScope(item(), offer([{ type: "cart_total", operator: "gte", value: 1 }]), ctx)).toBe(false);
	});

	it("getStorefrontItemOffers filters out checkout-only and ineligible offers", () => {
		const scoped = offer([{ type: "brands", operator: "in", value: ["apple"] }], { id: "scoped" });
		const checkout = offer([{ type: "cart_total", operator: "gte", value: 1 }], { id: "checkout" });
		const expired = offer([{ type: "brands", operator: "in", value: ["apple"] }], { id: "expired", schedule: { endDate: new Date("2000-01-01") } });
		expect(getStorefrontItemOffers(item(), [scoped, checkout, expired]).map((o) => o.id)).toEqual(["scoped"]);
	});

	it("getMatchedCartItems returns only matching lines", () => {
		const lines = [item(), item({ id: "p2:v2", productId: "p2", brandSlug: "samsung" })];
		expect(getMatchedCartItems(lines, offer([{ type: "brands", operator: "in", value: ["apple"] }]), ctx).map((l) => l.id)).toEqual(["p1:v1"]);
	});
});

describe("cartMatchesOffer", () => {
	it("is true for empty rules and checks cart-level thresholds", () => {
		expect(cartMatchesOffer(offer([]), ctx)).toBe(true);
		expect(cartMatchesOffer(offer([{ type: "cart_total", operator: "gte", value: 100_001 }]), ctx)).toBe(false);
		expect(cartMatchesOffer(offer([{ type: "cart_total", operator: "gte", value: 100_000 }]), ctx)).toBe(true);
	});
});
