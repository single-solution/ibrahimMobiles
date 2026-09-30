import { describe, expect, it } from "vitest";

import type { ActiveOffer } from "@store/shared";

import { buildEvaluatableItems, lineKey, priceOrder, validateLoyaltyRedemption, type PriceOrderInput, type ResolvedItem } from "./pricing";

const settings = { codSurchargePercent: 2, freeDeliveryThresholdRupees: 150_000, courierFlatFeeRupees: 300, loyaltyEarnPercent: 1 };

const resolvedItem = (overrides: Partial<ResolvedItem> = {}): ResolvedItem => ({
	productDoc: { _id: "p1", name: "iPhone 13", categorySlug: "phones", brandSlug: "apple" },
	variant: { _id: "v1", priceRupees: 100_000, gradeSlug: "a", attributes: { storage: "128GB" } },
	quantity: 1,
	...overrides,
});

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

const input = (overrides: Partial<PriceOrderInput> = {}): PriceOrderInput => ({
	items: [resolvedItem()],
	activeOffers: [],
	lockedOffers: [],
	paymentMethod: "bank-transfer",
	isCashOnDelivery: false,
	isCourierDelivery: false,
	settings,
	pointsRedeemed: 0,
	loyaltyBalance: null,
	...overrides,
});

function priced(overrides: Partial<PriceOrderInput> = {}) {
	const result = priceOrder(input(overrides));
	if ("error" in result) {
		throw new Error(result.error);
	}
	return result;
}

describe("evaluatable items", () => {
	it("keys lines by product:variant and carries catalog fields", () => {
		expect(lineKey(resolvedItem())).toBe("p1:v1");
		expect(buildEvaluatableItems([resolvedItem({ quantity: 2 })])[0]).toEqual({
			id: "p1:v1",
			productId: "p1",
			variantId: "v1",
			categorySlug: "phones",
			brandSlug: "apple",
			gradeSlug: "a",
			price: 100_000,
			quantity: 2,
			attributes: { storage: "128GB" },
		});
	});
});

describe("priceOrder", () => {
	it("prices a plain order and earns on the payable total", () => {
		const result = priced({ items: [resolvedItem({ quantity: 2 })] });
		expect(result.subtotalRupees).toBe(200_000);
		expect(result.totals.totalRupees).toBe(200_000);
		expect(result.pointsEarned).toBe(2_000);
		expect(result.appliedOfferIds).toEqual([]);
		expect(result.droppedOfferLocks).toEqual([]);
	});

	it("adds COD surcharge and courier fee below the free-delivery threshold", () => {
		const result = priced({ isCashOnDelivery: true, isCourierDelivery: true, paymentMethod: "cod" });
		expect(result.totals).toMatchObject({ paymentSurchargeRupees: 2_000, shippingRupees: 300, totalRupees: 102_300 });
	});

	it("honors a valid deal lock and records its title", () => {
		const items = [resolvedItem({ appliedOfferId: "deal" })];
		const result = priced({ items, activeOffers: [deal()], lockedOffers: [deal()] });
		expect(result.totals.offerDiscountRupees).toBe(10_000);
		expect(result.appliedOfferIds).toEqual(["deal"]);
		expect(items[0]?.appliedOfferTitle).toBe("Phone deal");
	});

	it("drops a stale (ended) lock instead of failing, and prices the line normally", () => {
		const ended = deal({ schedule: { endDate: new Date("2000-01-01T00:00:00Z") } });
		const items = [resolvedItem({ appliedOfferId: "deal", appliedOfferLockedAt: new Date() })];
		const result = priced({ items, activeOffers: [ended], lockedOffers: [ended] });
		expect(result.totals.offerDiscountRupees).toBe(0);
		expect(result.droppedOfferLocks).toEqual(["iPhone 13"]);
		expect(items[0]?.appliedOfferId).toBeUndefined();
		expect(items[0]?.appliedOfferLockedAt).toBeUndefined();
	});

	it("drops a lock whose offer no longer exists", () => {
		const result = priced({ items: [resolvedItem({ appliedOfferId: "gone" })] });
		expect(result.droppedOfferLocks).toEqual(["iPhone 13"]);
	});

	it("drops a lock that validates but no longer qualifies (min quantity)", () => {
		const minTwo = deal({
			conditions: [
				{ type: "categories", operator: "in", value: ["phones"] },
				{ type: "min_quantity", operator: "gte", value: 2 },
			],
		});
		const result = priced({ items: [resolvedItem({ appliedOfferId: "deal" })], activeOffers: [minTwo], lockedOffers: [minTwo] });
		expect(result.totals.offerDiscountRupees).toBe(0);
		expect(result.droppedOfferLocks).toEqual(["iPhone 13"]);
	});

	it("rounds fractional offer discounts once, like the client", () => {
		const odd = deal({ action: { type: "percentage_discount", value: 7.5, target: "matched_items" } });
		const result = priced({
			items: [resolvedItem({ variant: { _id: "v1", priceRupees: 999, gradeSlug: "a", attributes: {} }, appliedOfferId: "deal" })],
			activeOffers: [odd],
			lockedOffers: [odd],
		});
		expect(result.totals.offerDiscountRupees).toBe(75); // 74.925
		expect(result.totals.totalRupees).toBe(924);
	});

	describe("loyalty redemption", () => {
		it("applies valid points and earns on the reduced total", () => {
			const result = priced({ pointsRedeemed: 1_000, loyaltyBalance: 5_000 });
			expect(result.totals.pointsRedeemedRupees).toBe(1_000);
			expect(result.totals.totalRupees).toBe(99_000);
			expect(result.pointsEarned).toBe(990);
		});

		it("returns an error for points the server won't accept", () => {
			expect(priceOrder(input({ pointsRedeemed: 1_000, loyaltyBalance: null }))).toEqual({ error: "No loyalty balance is available for this customer." });
			expect(priceOrder(input({ pointsRedeemed: 50, loyaltyBalance: 5_000 }))).toEqual({ error: "Redeem at least 100 points or leave redemption off." });
			// Cap = 20% of the post-offer subtotal.
			expect(priceOrder(input({ pointsRedeemed: 20_001, loyaltyBalance: 50_000 }))).toEqual({ error: "You can redeem up to 20000 points on this order." });
		});

		it("blocks points when the applied checkout offer disallows them", () => {
			const noPoints: ActiveOffer = deal({
				id: "cart",
				conditions: [{ type: "cart_total", operator: "gte", value: 1 }],
				action: { type: "fixed_amount_discount", value: 500, target: "cart_total" },
				allowLoyaltyPoints: false,
			});
			expect(priceOrder(input({ activeOffers: [noPoints], pointsRedeemed: 200, loyaltyBalance: 5_000 }))).toEqual({
				error: "Loyalty points can't be combined with the current offers.",
			});
		});
	});
});

describe("validateLoyaltyRedemption", () => {
	const base = { pointsRedeemed: 100, loyaltyBalance: 1_000, isLoyaltyPointsAllowed: true, subtotalAfterOffersRupees: 10_000 };

	it("allows zero points regardless of other inputs", () => {
		expect(validateLoyaltyRedemption({ ...base, pointsRedeemed: 0, loyaltyBalance: null, isLoyaltyPointsAllowed: false })).toBeNull();
	});

	it("accepts the exact minimum and exact cap", () => {
		expect(validateLoyaltyRedemption(base)).toBeNull();
		expect(validateLoyaltyRedemption({ ...base, pointsRedeemed: 1_000, loyaltyBalance: 5_000, subtotalAfterOffersRupees: 5_000 })).toBeNull();
	});

	it("rejects one point over the cap or balance", () => {
		expect(validateLoyaltyRedemption({ ...base, pointsRedeemed: 1_001, loyaltyBalance: 5_000, subtotalAfterOffersRupees: 5_000 })).toMatch(/up to 1000/);
		expect(validateLoyaltyRedemption({ ...base, pointsRedeemed: 1_001, subtotalAfterOffersRupees: 100_000 })).toMatch(/up to 1000/);
	});
});
