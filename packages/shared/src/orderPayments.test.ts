import { describe, expect, it } from "vitest";

import { buildInvoiceMoneyRows, isFullyRefunded, netPaidRupees, parseMoneyAmount, summarizeOrderMoney, validateRefundAmount } from "./orderPayments";

describe("summarizeOrderMoney", () => {
	it("reports an order with no records as unpaid", () => {
		const summary = summarizeOrderMoney({ totalRupees: 50_000 });
		expect(summary).toMatchObject({ paidRupees: 0, refundedRupees: 0, netPaidRupees: 0, balanceDueRupees: 50_000, paymentState: "unpaid", refundState: "none" });
	});

	it("tracks partial payments (e.g. a COD advance) and the balance still due", () => {
		const summary = summarizeOrderMoney({ totalRupees: 50_000, payments: [{ amount: 5_000 }] });
		expect(summary.paymentState).toBe("partially-paid");
		expect(summary.balanceDueRupees).toBe(45_000);
	});

	it("marks paid once payments reach the total and never shows a negative balance", () => {
		const summary = summarizeOrderMoney({ totalRupees: 50_000, payments: [{ amount: 5_000 }, { amount: 46_000 }] });
		expect(summary.paymentState).toBe("paid");
		expect(summary.balanceDueRupees).toBe(0);
	});

	it("distinguishes partial and full refunds", () => {
		const partial = summarizeOrderMoney({ totalRupees: 50_000, payments: [{ amount: 50_000 }], refunds: [{ amount: 10_000 }] });
		expect(partial.refundState).toBe("partial");
		expect(partial.netPaidRupees).toBe(40_000);
		expect(partial.refundableRupees).toBe(40_000);

		const full = summarizeOrderMoney({ totalRupees: 50_000, payments: [{ amount: 50_000 }], refunds: [{ amount: 10_000 }, { amount: 40_000 }] });
		expect(full.refundState).toBe("full");
		expect(full.netPaidRupees).toBe(0);
	});

	it("ignores junk amounts", () => {
		expect(summarizeOrderMoney({ totalRupees: 100, payments: [{ amount: -5 }, { amount: Number.NaN }, { amount: 40 }] }).paidRupees).toBe(40);
	});
});

describe("netPaidRupees / isFullyRefunded", () => {
	it("floors net paid at zero", () => {
		expect(netPaidRupees([{ amount: 100 }], [{ amount: 150 }])).toBe(0);
		expect(netPaidRupees([{ amount: 100 }], [{ amount: 30 }])).toBe(70);
	});

	it("requires something paid before an order counts as fully refunded", () => {
		expect(isFullyRefunded(0, 0)).toBe(false);
		expect(isFullyRefunded(100, 99)).toBe(false);
		expect(isFullyRefunded(100, 100)).toBe(true);
	});
});

describe("parseMoneyAmount", () => {
	it("accepts positive whole rupees from numbers or strings", () => {
		expect(parseMoneyAmount(2500)).toBe(2500);
		expect(parseMoneyAmount(" 2500 ")).toBe(2500);
	});

	it("rejects zero, negatives, fractions and garbage", () => {
		expect(parseMoneyAmount(0)).toHaveProperty("error");
		expect(parseMoneyAmount(-1)).toHaveProperty("error");
		expect(parseMoneyAmount(10.5)).toHaveProperty("error");
		expect(parseMoneyAmount("abc")).toHaveProperty("error");
		expect(parseMoneyAmount(undefined)).toHaveProperty("error");
	});
});

describe("validateRefundAmount", () => {
	it("blocks refunds on orders with nothing paid", () => {
		expect(validateRefundAmount(100, { refundableRupees: 0 }).ok).toBe(false);
	});

	it("caps refunds at the amount still held", () => {
		expect(validateRefundAmount(100, { refundableRupees: 100 }).ok).toBe(true);
		expect(validateRefundAmount(101, { refundableRupees: 100 }).ok).toBe(false);
	});
});

describe("buildInvoiceMoneyRows", () => {
	it("is empty for orders with no money records", () => {
		expect(buildInvoiceMoneyRows({ totalRupees: 1000 })).toEqual([]);
	});

	it("lists payments, refunds, net and the balance still due", () => {
		const rows = buildInvoiceMoneyRows({
			totalRupees: 10_000,
			payments: [{ amount: 2_000, method: "bank-transfer", recordedAt: "2026-09-01T10:00:00Z" }],
			refunds: [{ amount: 500, method: "cash", recordedAt: "2026-09-02T10:00:00Z" }],
			isCashOnDelivery: true,
		});
		expect(rows.map((row) => row.kind)).toEqual(["payment", "refund", "net", "balance"]);
		expect(rows[0]?.label).toContain("Bank transfer");
		expect(rows[3]?.label).toBe("Cash due on delivery");
	});
});
