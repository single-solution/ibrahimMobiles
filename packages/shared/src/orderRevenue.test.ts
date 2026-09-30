import { describe, expect, it } from "vitest";

import { isRevenueStatus, netOrderRevenueRupees, orderRefundedRupees, REVENUE_STATUSES, revenueStatusMatch } from "./orderRevenue";

describe("REVENUE_STATUSES", () => {
	it("counts accepted and fulfilled orders only", () => {
		expect([...REVENUE_STATUSES]).toEqual(["confirmed", "packed", "dispatched", "delivered"]);
		for (const status of ["pending-payment", "awaiting-confirmation", "cancelled", "refunded", "returned"]) {
			expect(isRevenueStatus(status)).toBe(false);
		}
		expect(isRevenueStatus(undefined)).toBe(false);
		expect(isRevenueStatus("delivered")).toBe(true);
	});

	it("builds a status $match", () => {
		expect(revenueStatusMatch()).toEqual({ status: { $in: ["confirmed", "packed", "dispatched", "delivered"] } });
	});
});

describe("netOrderRevenueRupees", () => {
	it("is zero for non-revenue statuses", () => {
		expect(netOrderRevenueRupees({ status: "cancelled", totals: { totalRupees: 5000 } })).toBe(0);
		expect(netOrderRevenueRupees({ status: "awaiting-confirmation", totals: { totalRupees: 5000 } })).toBe(0);
	});

	it("subtracts refunds and guards a missing field", () => {
		expect(netOrderRevenueRupees({ status: "delivered", totals: { totalRupees: 5000 } })).toBe(5000);
		expect(netOrderRevenueRupees({ status: "delivered", totals: { totalRupees: 5000 }, refunds: [{ amount: 1200 }, { amount: 300 }] })).toBe(3500);
		expect(netOrderRevenueRupees({ status: "delivered", totals: { totalRupees: 1000 }, refunds: [{ amount: 5000 }] })).toBe(0);
	});

	it("ignores negative or malformed refund amounts", () => {
		expect(orderRefundedRupees({ refunds: [{ amount: -50 }, { amount: Number.NaN }, {}] })).toBe(0);
		expect(orderRefundedRupees({ refunds: null })).toBe(0);
	});
});
