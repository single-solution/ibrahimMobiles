import { describe, expect, it } from "vitest";

import { computeItemOfferDiscount, computeLockedItemOfferDiscount, evaluateCartOffers, resolveOfferMinQuantity, type ActiveOffer, type EvaluatableItem } from "./offerEvaluator";

function item(overrides: Partial<EvaluatableItem> = {}): EvaluatableItem {
	return {
		id: "p1:v1",
		productId: "p1",
		variantId: "v1",
		categorySlug: "phones",
		brandSlug: "apple",
		gradeSlug: "a",
		price: 100_000,
		quantity: 1,
		attributes: {},
		...overrides,
	};
}

function offer(overrides: Partial<ActiveOffer> = {}): ActiveOffer {
	return {
		id: "o1",
		title: "Offer",
		conditions: [{ type: "categories", operator: "in", value: ["phones"] }],
		action: { type: "percentage_discount", value: 10, target: "matched_items" },
		schedule: {},
		isStackable: false,
		allowLoyaltyPoints: true,
		...overrides,
	};
}

const cartOffer = (overrides: Partial<ActiveOffer> = {}) =>
	offer({
		id: "cart",
		title: "Cart deal",
		conditions: [{ type: "cart_total", operator: "gte", value: 50_000 }],
		action: { type: "fixed_amount_discount", value: 1_000, target: "cart_total" },
		...overrides,
	});

describe("resolveOfferMinQuantity", () => {
	it("defaults to 1 and reads a gte min_quantity rule", () => {
		expect(resolveOfferMinQuantity(offer())).toBe(1);
		expect(resolveOfferMinQuantity(offer({ conditions: [{ type: "min_quantity", operator: "gte", value: "2.7" }] }))).toBe(2);
	});

	it("ignores non-positive or non-gte rules", () => {
		expect(resolveOfferMinQuantity(offer({ conditions: [{ type: "min_quantity", operator: "gte", value: 0 }] }))).toBe(1);
		expect(resolveOfferMinQuantity(offer({ conditions: [{ type: "min_quantity", operator: "lte", value: 5 }] }))).toBe(1);
	});
});

describe("computeItemOfferDiscount", () => {
	it("applies percentage and fixed discounts to matched lines", () => {
		expect(computeItemOfferDiscount(item({ quantity: 2 }), offer())).toBe(20_000);
		expect(computeItemOfferDiscount(item({ quantity: 3 }), offer({ action: { type: "fixed_amount_discount", value: 500, target: "matched_items" } }))).toBe(1_500);
	});

	it("caps a fixed discount at the line total", () => {
		expect(computeItemOfferDiscount(item({ price: 300 }), offer({ action: { type: "fixed_amount_discount", value: 500, target: "matched_items" } }))).toBe(300);
	});

	it("clamps percentages to 0–100%", () => {
		expect(computeItemOfferDiscount(item(), offer({ action: { type: "percentage_discount", value: 150, target: "matched_items" } }))).toBe(100_000);
		expect(computeItemOfferDiscount(item(), offer({ action: { type: "percentage_discount", value: -5, target: "matched_items" } }))).toBe(0);
		expect(computeItemOfferDiscount(item(), offer({ action: { type: "percentage_discount", value: Number.NaN, target: "matched_items" } }))).toBe(0);
	});

	it("gives nothing for cart-level, free-shipping and BOGO actions", () => {
		expect(computeItemOfferDiscount(item(), offer({ action: { type: "percentage_discount", value: 10, target: "cart_total" } }))).toBe(0);
		expect(computeItemOfferDiscount(item(), offer({ action: { type: "free_shipping", value: 0, target: "matched_items" } }))).toBe(0);
		expect(computeItemOfferDiscount(item(), offer({ action: { type: "buy_x_get_y", value: 1, target: "matched_items" } }))).toBe(0);
	});
});

describe("computeLockedItemOfferDiscount", () => {
	it("requires the storefront scope to match", () => {
		expect(computeLockedItemOfferDiscount(item({ categorySlug: "tablets" }), offer(), { cartTotal: 100_000 })).toBe(0);
		expect(computeLockedItemOfferDiscount(item(), offer(), { cartTotal: 100_000 })).toBe(10_000);
	});

	it("enforces min quantity", () => {
		const minTwo = offer({
			conditions: [
				{ type: "categories", operator: "in", value: ["phones"] },
				{ type: "min_quantity", operator: "gte", value: 2 },
			],
		});
		expect(computeLockedItemOfferDiscount(item({ quantity: 1 }), minTwo, { cartTotal: 0 })).toBe(0);
		expect(computeLockedItemOfferDiscount(item({ quantity: 2 }), minTwo, { cartTotal: 0 })).toBe(20_000);
	});

	it("honors a lapsed offer only when honorLock is set", () => {
		const expired = offer({ schedule: { endDate: new Date("2000-01-01T00:00:00Z") } });
		expect(computeLockedItemOfferDiscount(item(), expired, { cartTotal: 0 })).toBe(0);
		expect(computeLockedItemOfferDiscount(item(), expired, { cartTotal: 0 }, { honorLock: true })).toBe(10_000);
	});

	it("never applies checkout-only offers as a line lock", () => {
		expect(computeLockedItemOfferDiscount(item(), cartOffer(), { cartTotal: 100_000 })).toBe(0);
	});
});

describe("evaluateCartOffers", () => {
	it("returns list totals when nothing applies", () => {
		const result = evaluateCartOffers([item({ quantity: 2 })], []);
		expect(result.totalDiscount).toBe(0);
		expect(result.finalTotal).toBe(200_000);
		expect(result.appliedOfferIds).toEqual([]);
		expect(result.isLoyaltyPointsAllowed).toBe(true);
		expect(result.freeShipping).toBe(false);
	});

	it("applies a line lock only for the line that carries it", () => {
		const lines = [item(), item({ id: "p2:v2", productId: "p2", variantId: "v2" })];
		const result = evaluateCartOffers(lines, [offer()], { lineOfferIds: { "p1:v1": "o1" } });
		expect(result.totalDiscount).toBe(10_000);
		expect(result.itemDiscounts.get("p1:v1")?.[0]?.discountAmount).toBe(10_000);
		expect(result.itemDiscounts.has("p2:v2")).toBe(false);
		expect(result.appliedOfferIds).toEqual(["o1"]);
	});

	it("ignores a lock id that is not in the offer list", () => {
		const result = evaluateCartOffers([item()], [], { lineOfferIds: { "p1:v1": "missing" } });
		expect(result.totalDiscount).toBe(0);
	});

	it("applies at most one cart-wide offer, in list order", () => {
		const second = cartOffer({ id: "cart2", action: { type: "fixed_amount_discount", value: 5_000, target: "cart_total" } });
		const result = evaluateCartOffers([item()], [cartOffer(), second]);
		expect(result.appliedOfferIds).toEqual(["cart"]);
		expect(result.totalDiscount).toBe(1_000);
		expect(result.finalTotal).toBe(99_000);
	});

	it("respects the cart_total threshold boundary", () => {
		expect(evaluateCartOffers([item({ price: 49_999 })], [cartOffer()]).totalDiscount).toBe(0);
		expect(evaluateCartOffers([item({ price: 50_000 })], [cartOffer()]).totalDiscount).toBe(1_000);
	});

	it("matches payment-method offers only for that method", () => {
		const cod = cartOffer({
			conditions: [{ type: "payment_method", operator: "in", value: ["bank-transfer"] }],
			action: { type: "percentage_discount", value: 2, target: "cart_total" },
		});
		expect(evaluateCartOffers([item()], [cod], { paymentMethod: "cod" }).totalDiscount).toBe(0);
		expect(evaluateCartOffers([item()], [cod], { paymentMethod: "bank-transfer" }).totalDiscount).toBe(2_000);
		expect(evaluateCartOffers([item()], [cod]).totalDiscount).toBe(0);
	});

	it("flags free shipping from a cart-wide free_shipping offer", () => {
		const ship = cartOffer({ action: { type: "free_shipping", value: 0, target: "cart_total" } });
		const result = evaluateCartOffers([item()], [ship]);
		expect(result.freeShipping).toBe(true);
		expect(result.totalDiscount).toBe(0);
		expect(result.appliedOfferIds).toEqual(["cart"]);
	});

	it("turns loyalty off when the applied cart offer disallows it", () => {
		const result = evaluateCartOffers([item()], [cartOffer({ allowLoyaltyPoints: false })]);
		expect(result.isLoyaltyPointsAllowed).toBe(false);
	});

	it("skips ineligible (expired / exhausted) cart offers", () => {
		expect(evaluateCartOffers([item()], [cartOffer({ schedule: { endDate: new Date("2000-01-01T00:00:00Z") } })]).totalDiscount).toBe(0);
		expect(evaluateCartOffers([item()], [cartOffer({ usageLimit: 5, usageCount: 5 })]).totalDiscount).toBe(0);
	});

	describe("stacking", () => {
		it("does not add a cart-wide offer on top of a non-stackable line deal", () => {
			const result = evaluateCartOffers([item()], [offer(), cartOffer({ isStackable: true })], { lineOfferIds: { "p1:v1": "o1" } });
			expect(result.appliedOfferIds).toEqual(["o1"]);
			expect(result.totalDiscount).toBe(10_000);
		});

		it("does not add a non-stackable cart-wide offer on top of a stackable line deal", () => {
			const result = evaluateCartOffers([item()], [offer({ isStackable: true }), cartOffer()], { lineOfferIds: { "p1:v1": "o1" } });
			expect(result.appliedOfferIds).toEqual(["o1"]);
		});

		it("combines when both sides are stackable (cart offer sees the post-deal total)", () => {
			const percentCart = cartOffer({ isStackable: true, action: { type: "percentage_discount", value: 10, target: "cart_total" } });
			const result = evaluateCartOffers([item()], [offer({ isStackable: true }), percentCart], { lineOfferIds: { "p1:v1": "o1" } });
			expect(result.appliedOfferIds).toEqual(["o1", "cart"]);
			expect(result.totalDiscount).toBe(10_000 + 9_000);
			expect(result.finalTotal).toBe(81_000);
		});

		it("still applies a cart-wide offer when no line deal applied", () => {
			const result = evaluateCartOffers([item()], [offer(), cartOffer()]);
			expect(result.appliedOfferIds).toEqual(["cart"]);
		});
	});

	it("honors a lapsed locked offer passed as lockedCatalogOffers", () => {
		const expired = offer({ schedule: { endDate: new Date("2000-01-01T00:00:00Z") } });
		const withoutLock = evaluateCartOffers([item()], [expired], { lineOfferIds: { "p1:v1": "o1" } });
		const withLock = evaluateCartOffers([item()], [], { lineOfferIds: { "p1:v1": "o1" }, lockedCatalogOffers: [expired] });
		expect(withoutLock.totalDiscount).toBe(0);
		expect(withLock.totalDiscount).toBe(10_000);
	});

	it("keeps fractional discounts unrounded (callers round once)", () => {
		const result = evaluateCartOffers([item({ price: 999 })], [offer({ action: { type: "percentage_discount", value: 7.5, target: "matched_items" } })], {
			lineOfferIds: { "p1:v1": "o1" },
		});
		expect(result.totalDiscount).toBeCloseTo(74.925, 5);
	});
});
