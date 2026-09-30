import { describe, expect, it } from "vitest";

import { validateAdminStatusChange, type AdminStatusChangeInput } from "./statusChange";

const all: AdminStatusChangeInput = { permissions: { canCancel: true, canRefund: true } };

describe("validateAdminStatusChange — fulfillment path", () => {
	it("applies one forward step from either unconfirmed state", () => {
		expect(validateAdminStatusChange({ status: "pending-payment" }, "confirmed", all)).toEqual({ outcome: "apply" });
		expect(validateAdminStatusChange({ status: "awaiting-confirmation" }, "confirmed", all)).toEqual({ outcome: "apply" });
		expect(validateAdminStatusChange({ status: "dispatched" }, "delivered", all)).toEqual({ outcome: "apply" });
	});

	it("reports an unchanged status instead of applying it", () => {
		expect(validateAdminStatusChange({ status: "packed" }, "packed", all).outcome).toBe("unchanged");
	});

	it("rejects skipped steps, closed orders, backward moves after dispatch and lifecycle violations", () => {
		expect(validateAdminStatusChange({ status: "confirmed" }, "dispatched", all)).toMatchObject({ outcome: "reject", kind: "invalid" });
		expect(validateAdminStatusChange({ status: "cancelled" }, "confirmed", all)).toMatchObject({ outcome: "reject" });
		expect(validateAdminStatusChange({ status: "delivered" }, "dispatched", all)).toMatchObject({ reason: "Status cannot be moved backward once dispatched." });
		expect(validateAdminStatusChange({ status: "dispatched" }, "cancelled", all)).toMatchObject({ outcome: "reject", kind: "invalid" });
		expect(validateAdminStatusChange({ status: "awaiting-confirmation" }, "packed", all).outcome).toBe("reject");
	});

	it("requires a dispatch video for packed (stored or sent with the request)", () => {
		expect(validateAdminStatusChange({ status: "confirmed" }, "packed", all).outcome).toBe("reject");
		expect(validateAdminStatusChange({ status: "confirmed", dispatchVideoUrl: "https://v" }, "packed", all).outcome).toBe("apply");
		expect(validateAdminStatusChange({ status: "confirmed" }, "packed", { ...all, dispatchVideoUrl: " https://v " }).outcome).toBe("apply");
	});

	it("requires every IMEI / serial before dispatch", () => {
		expect(validateAdminStatusChange({ status: "packed" }, "dispatched", { ...all, missingSerialLines: ["iPhone 13"] })).toEqual({
			outcome: "reject",
			kind: "invalid",
			reason: "Enter an IMEI / serial for every unit before dispatching: iPhone 13.",
		});
		expect(validateAdminStatusChange({ status: "packed" }, "dispatched", { ...all, missingSerialLines: [] }).outcome).toBe("apply");
	});
});

describe("validateAdminStatusChange — cancel, refund, return", () => {
	it("needs order_cancel / order_refund (forbidden, not invalid)", () => {
		const none: AdminStatusChangeInput = { permissions: { canCancel: false, canRefund: false } };
		expect(validateAdminStatusChange({ status: "confirmed" }, "cancelled", none)).toMatchObject({ outcome: "reject", kind: "forbidden" });
		expect(validateAdminStatusChange({ status: "delivered", totals: { totalRupees: 100 } }, "refunded", none)).toMatchObject({ outcome: "reject", kind: "forbidden" });
		expect(validateAdminStatusChange({ status: "confirmed" }, "cancelled", all).outcome).toBe("apply");
	});

	it("allows refunded only when recorded refunds cover every payment", () => {
		const paid = { status: "delivered", totals: { totalRupees: 1000 }, payments: [{ amount: 1000 }] };
		expect(validateAdminStatusChange({ ...paid, refunds: [{ amount: 400 }] }, "refunded", all)).toMatchObject({ outcome: "reject", kind: "invalid" });
		expect(validateAdminStatusChange({ ...paid, refunds: [{ amount: 1000 }] }, "refunded", all).outcome).toBe("apply");
	});

	it("needs a return reason, only from dispatched / delivered, and RTO only before delivery", () => {
		expect(validateAdminStatusChange({ status: "confirmed" }, "returned", { ...all, returnReason: "customer-return" }).outcome).toBe("reject");
		expect(validateAdminStatusChange({ status: "delivered" }, "returned", { ...all, returnReason: null }).outcome).toBe("reject");
		expect(validateAdminStatusChange({ status: "delivered" }, "returned", { ...all, returnReason: "rto" }).outcome).toBe("reject");
		expect(validateAdminStatusChange({ status: "dispatched" }, "returned", { ...all, returnReason: "rto" })).toEqual({ outcome: "apply", returnReason: "rto" });
		expect(validateAdminStatusChange({ status: "delivered" }, "returned", { ...all, returnReason: "customer-return" })).toEqual({
			outcome: "apply",
			returnReason: "customer-return",
		});
	});
});
