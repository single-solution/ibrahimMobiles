import { describe, expect, it } from "vitest";

import { formatPoints, isLoyaltyEarnCredited, LOYALTY_MAX_REDEEM_PERCENT, maxRedeemable, pointsEarnedFor, pointsToRupees } from "./loyalty";

describe("pointsEarnedFor", () => {
	it("floors the earn so partial points are never granted", () => {
		expect(pointsEarnedFor(10_000, 1)).toBe(100);
		expect(pointsEarnedFor(199, 1)).toBe(1);
		expect(pointsEarnedFor(99, 1)).toBe(0);
		expect(pointsEarnedFor(1_050, 2.5)).toBe(26); // 26.25
	});

	it("earns nothing on zero/negative totals or negative rates", () => {
		expect(pointsEarnedFor(0, 5)).toBe(0);
		expect(pointsEarnedFor(-500, 5)).toBe(0);
		expect(pointsEarnedFor(10_000, -2)).toBe(0);
	});
});

describe("pointsToRupees", () => {
	it("is 1:1, floored and never negative", () => {
		expect(pointsToRupees(250)).toBe(250);
		expect(pointsToRupees(10.9)).toBe(10);
		expect(pointsToRupees(-5)).toBe(0);
	});
});

describe("maxRedeemable", () => {
	it(`caps at ${LOYALTY_MAX_REDEEM_PERCENT}% of the subtotal`, () => {
		expect(maxRedeemable(10_000, 50_000)).toBe(2_000);
		expect(maxRedeemable(10_004, 50_000)).toBe(2_000); // floor(2000.8)
	});

	it("caps at the available balance", () => {
		expect(maxRedeemable(100_000, 750)).toBe(750);
	});

	it("is zero for empty carts, zero balances and negative inputs", () => {
		expect(maxRedeemable(0, 1_000)).toBe(0);
		expect(maxRedeemable(10_000, 0)).toBe(0);
		expect(maxRedeemable(-100, 1_000)).toBe(0);
		expect(maxRedeemable(10_000, -5)).toBe(0);
	});
});

describe("formatting helpers", () => {
	it("formats points with separators, singular and negatives", () => {
		expect(formatPoints(1)).toBe("1 point");
		expect(formatPoints(1_234)).toBe("1,234 points");
		expect(formatPoints(-20)).toBe("−20 points");
	});

	it("credits earn only once delivered", () => {
		expect(isLoyaltyEarnCredited("delivered")).toBe(true);
		expect(isLoyaltyEarnCredited("dispatched")).toBe(false);
		expect(isLoyaltyEarnCredited(undefined)).toBe(false);
	});
});
