import { describe, expect, it } from "vitest";

import { computeCheckoutTotals, computeCodSurchargeRupees, roundOfferDiscountRupees, type CheckoutTotalsInput } from "./paymentTotals";
import { computeCourierShippingRupees } from "./shippingTotals";

describe("computeCodSurchargeRupees", () => {
	it("is zero for a zero / negative percent or empty subtotal", () => {
		expect(computeCodSurchargeRupees(10_000, 0)).toBe(0);
		expect(computeCodSurchargeRupees(10_000, -3)).toBe(0);
		expect(computeCodSurchargeRupees(0, 3)).toBe(0);
	});

	it("rounds half up to whole rupees", () => {
		expect(computeCodSurchargeRupees(1_050, 1)).toBe(11); // 10.5 → 11
		expect(computeCodSurchargeRupees(1_049, 1)).toBe(10); // 10.49 → 10
		expect(computeCodSurchargeRupees(99_999, 2.5)).toBe(2_500); // 2499.975
	});
});

describe("roundOfferDiscountRupees", () => {
	it("rounds half up and clamps to [0, subtotal]", () => {
		expect(roundOfferDiscountRupees(12_345, 1_234.5)).toBe(1_235);
		expect(roundOfferDiscountRupees(12_345, 1_234.49)).toBe(1_234);
		expect(roundOfferDiscountRupees(1_000, 1_500)).toBe(1_000);
		expect(roundOfferDiscountRupees(1_000, -5)).toBe(0);
	});

});

describe("computeCourierShippingRupees", () => {
	const base = { isCourierDelivery: true, subtotalAfterOffersRupees: 5_000, freeDeliveryThresholdRupees: 10_000, courierFlatFeeRupees: 250, offerGrantsFreeShipping: false };

	it("is free for pickup and when an offer grants free shipping", () => {
		expect(computeCourierShippingRupees({ ...base, isCourierDelivery: false })).toBe(0);
		expect(computeCourierShippingRupees({ ...base, offerGrantsFreeShipping: true })).toBe(0);
	});

	it("charges below the threshold and is free at or above it", () => {
		expect(computeCourierShippingRupees(base)).toBe(250);
		expect(computeCourierShippingRupees({ ...base, subtotalAfterOffersRupees: 9_999 })).toBe(250);
		expect(computeCourierShippingRupees({ ...base, subtotalAfterOffersRupees: 10_000 })).toBe(0);
	});

	it("always charges when the threshold is 0, and floors / clamps settings", () => {
		expect(computeCourierShippingRupees({ ...base, freeDeliveryThresholdRupees: 0, subtotalAfterOffersRupees: 1_000_000 })).toBe(250);
		expect(computeCourierShippingRupees({ ...base, courierFlatFeeRupees: 249.9 })).toBe(249);
		expect(computeCourierShippingRupees({ ...base, courierFlatFeeRupees: -10 })).toBe(0);
	});
});

describe("computeCheckoutTotals", () => {
	const input = (overrides: Partial<CheckoutTotalsInput> = {}): CheckoutTotalsInput => ({
		subtotalRupees: 100_000,
		offerDiscountRupees: 0,
		isCashOnDelivery: false,
		codSurchargePercent: 2,
		isCourierDelivery: false,
		freeDeliveryThresholdRupees: 50_000,
		courierFlatFeeRupees: 300,
		offerGrantsFreeShipping: false,
		pointsRedeemed: 0,
		...overrides,
	});

	it("matches the checkout post-offer subtotal (cart ↔ checkout parity)", () => {
		const totals = computeCheckoutTotals(input({ subtotalRupees: 12_345, offerDiscountRupees: 1_234.5 }));
		expect(12_345 - roundOfferDiscountRupees(12_345, 1_234.5)).toBe(totals.subtotalAfterOffersRupees);
	});

	it("passes a plain pickup bank-transfer order straight through", () => {
		expect(computeCheckoutTotals(input())).toEqual({
			offerDiscountRupees: 0,
			subtotalAfterOffersRupees: 100_000,
			paymentSurchargeRupees: 0,
			shippingRupees: 0,
			pointsRedeemedRupees: 0,
			totalRupees: 100_000,
		});
	});

	it("rounds the discount before computing the COD surcharge", () => {
		// Raw discount 7499.5 → 7500; surcharge on 92,500 (not 92,500.5).
		const totals = computeCheckoutTotals(input({ offerDiscountRupees: 7_499.5, isCashOnDelivery: true }));
		expect(totals.offerDiscountRupees).toBe(7_500);
		expect(totals.subtotalAfterOffersRupees).toBe(92_500);
		expect(totals.paymentSurchargeRupees).toBe(1_850);
		expect(totals.totalRupees).toBe(94_350);
	});

	it("evaluates the free-delivery threshold on the rounded post-offer subtotal", () => {
		// 50,000.4 discount rounds to 50,000 → post-offer 50,000 → free shipping.
		const totals = computeCheckoutTotals(input({ offerDiscountRupees: 49_999.6, isCourierDelivery: true }));
		expect(totals.subtotalAfterOffersRupees).toBe(50_000);
		expect(totals.shippingRupees).toBe(0);
		const below = computeCheckoutTotals(input({ offerDiscountRupees: 50_000.6, isCourierDelivery: true }));
		expect(below.subtotalAfterOffersRupees).toBe(49_999);
		expect(below.shippingRupees).toBe(300);
	});

	it("clamps the discount into [0, subtotal]", () => {
		expect(computeCheckoutTotals(input({ offerDiscountRupees: 250_000 })).subtotalAfterOffersRupees).toBe(0);
		expect(computeCheckoutTotals(input({ offerDiscountRupees: -50 })).offerDiscountRupees).toBe(0);
	});

	it("subtracts redeemed points and never goes below zero", () => {
		expect(computeCheckoutTotals(input({ pointsRedeemed: 1_500 })).totalRupees).toBe(98_500);
		expect(computeCheckoutTotals(input({ subtotalRupees: 100, pointsRedeemed: 1_000 })).totalRupees).toBe(0);
		expect(computeCheckoutTotals(input({ pointsRedeemed: -10 })).pointsRedeemedRupees).toBe(0);
	});

	it("adds shipping and surcharge together for a courier COD order", () => {
		const totals = computeCheckoutTotals(input({ subtotalRupees: 20_000, isCashOnDelivery: true, isCourierDelivery: true }));
		expect(totals).toMatchObject({ paymentSurchargeRupees: 400, shippingRupees: 300, totalRupees: 20_700 });
	});
});
