import { describe, expect, it } from "vitest";

import { computeCodAdvanceRupees, isRtoFlagged, resolveCodCheckout, resolveCodConfirmationHours, type CodSafetySettings } from "./codSafety";

const BASE: CodSafetySettings = {
	codMaxOrderRupees: 0,
	codAdvanceRupees: 0,
	codAdvancePercent: 0,
	rtoWarningThreshold: 2,
	rtoRequireAdvance: false,
};

describe("isRtoFlagged", () => {
	it("flags customers at or above the threshold", () => {
		expect(isRtoFlagged(1, 2)).toBe(false);
		expect(isRtoFlagged(2, 2)).toBe(true);
		expect(isRtoFlagged(5, 2)).toBe(true);
	});

	it("never flags when the threshold is 0 or the count is missing", () => {
		expect(isRtoFlagged(10, 0)).toBe(false);
		expect(isRtoFlagged(undefined, 2)).toBe(false);
	});
});

describe("computeCodAdvanceRupees", () => {
	it("prefers the flat amount and caps it at the total", () => {
		expect(computeCodAdvanceRupees(50_000, { codAdvanceRupees: 2_000, codAdvancePercent: 10 })).toBe(2_000);
		expect(computeCodAdvanceRupees(1_000, { codAdvanceRupees: 2_000, codAdvancePercent: 0 })).toBe(1_000);
	});

	it("rounds a percent advance up to whole rupees", () => {
		expect(computeCodAdvanceRupees(33_333, { codAdvanceRupees: 0, codAdvancePercent: 10 })).toBe(3_334);
	});

	it("is 0 when nothing is configured", () => {
		expect(computeCodAdvanceRupees(50_000, { codAdvanceRupees: 0, codAdvancePercent: 0 })).toBe(0);
	});
});

describe("resolveCodCheckout", () => {
	it("allows plain COD with no advance by default", () => {
		expect(resolveCodCheckout({ totalRupees: 50_000, settings: BASE, canCollectAdvance: true })).toEqual({ ok: true, advanceRupees: 0, flagged: false });
	});

	it("refuses orders above the COD cap", () => {
		const decision = resolveCodCheckout({ totalRupees: 150_001, settings: { ...BASE, codMaxOrderRupees: 150_000 }, canCollectAdvance: true });
		expect(decision.ok).toBe(false);
		expect(decision.ok ? null : decision.reason).toBe("over-cap");
	});

	it("allows orders exactly at the cap", () => {
		expect(resolveCodCheckout({ totalRupees: 150_000, settings: { ...BASE, codMaxOrderRupees: 150_000 }, canCollectAdvance: true }).ok).toBe(true);
	});

	it("applies a store-wide advance when bank details exist", () => {
		expect(resolveCodCheckout({ totalRupees: 50_000, settings: { ...BASE, codAdvanceRupees: 3_000 }, canCollectAdvance: true })).toEqual({
			ok: true,
			advanceRupees: 3_000,
			flagged: false,
		});
	});

	it("drops a store-wide advance when it can't be collected", () => {
		expect(resolveCodCheckout({ totalRupees: 50_000, settings: { ...BASE, codAdvanceRupees: 3_000 }, canCollectAdvance: false })).toEqual({
			ok: true,
			advanceRupees: 0,
			flagged: false,
		});
	});

	it("flags repeat-RTO customers without changing checkout unless advance is required", () => {
		expect(resolveCodCheckout({ totalRupees: 50_000, settings: BASE, returnToOriginCount: 3, canCollectAdvance: true })).toEqual({ ok: true, advanceRupees: 0, flagged: true });
	});

	it("requires the configured advance from flagged customers", () => {
		const settings = { ...BASE, rtoRequireAdvance: true, codAdvancePercent: 20 };
		expect(resolveCodCheckout({ totalRupees: 50_000, settings, returnToOriginCount: 2, canCollectAdvance: true })).toEqual({ ok: true, advanceRupees: 10_000, flagged: true });
	});

	it("refuses COD for flagged customers when no advance can be taken", () => {
		const noAmount = resolveCodCheckout({ totalRupees: 50_000, settings: { ...BASE, rtoRequireAdvance: true }, returnToOriginCount: 2, canCollectAdvance: true });
		expect(noAmount.ok ? null : noAmount.reason).toBe("advance-unavailable");
		const noBank = resolveCodCheckout({
			totalRupees: 50_000,
			settings: { ...BASE, rtoRequireAdvance: true, codAdvanceRupees: 1_000 },
			returnToOriginCount: 2,
			canCollectAdvance: false,
		});
		expect(noBank.ok ? null : noBank.reason).toBe("advance-unavailable");
	});
});

describe("resolveCodConfirmationHours", () => {
	it("defaults, clamps and keeps 0 as 'never expire'", () => {
		expect(resolveCodConfirmationHours(Number.NaN)).toBe(24);
		expect(resolveCodConfirmationHours(-3)).toBe(24);
		expect(resolveCodConfirmationHours(0)).toBe(0);
		expect(resolveCodConfirmationHours(0.5)).toBe(1);
		expect(resolveCodConfirmationHours(10_000)).toBe(336);
	});
});
