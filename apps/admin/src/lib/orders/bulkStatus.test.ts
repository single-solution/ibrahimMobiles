import { describe, expect, it } from "vitest";

import { BULK_ORDER_LIMIT, checkBulkStatusChange, isBulkStatusTarget, readBulkOrderIds } from "./bulkStatus";

const canCancel = { canCancel: true };

describe("checkBulkStatusChange", () => {
	it("applies one forward fulfillment step", () => {
		expect(checkBulkStatusChange({ status: "pending-payment" }, "confirmed", canCancel)).toEqual({ outcome: "apply" });
		expect(checkBulkStatusChange({ status: "awaiting-confirmation" }, "confirmed", canCancel)).toEqual({ outcome: "apply" });
		expect(checkBulkStatusChange({ status: "dispatched" }, "delivered", canCancel)).toEqual({ outcome: "apply" });
	});

	it("skips orders already in the target status", () => {
		expect(checkBulkStatusChange({ status: "confirmed" }, "confirmed", canCancel).outcome).toBe("skip");
	});

	it("rejects skipped steps, closed orders and lifecycle violations", () => {
		expect(checkBulkStatusChange({ status: "confirmed" }, "dispatched", canCancel).outcome).toBe("reject");
		expect(checkBulkStatusChange({ status: "cancelled" }, "confirmed", canCancel).outcome).toBe("reject");
		expect(checkBulkStatusChange({ status: "dispatched" }, "cancelled", canCancel).outcome).toBe("reject");
		expect(checkBulkStatusChange({ status: "delivered" }, "confirmed", canCancel).outcome).toBe("reject");
	});

	it("enforces dispatch video, serials and cancel permission", () => {
		expect(checkBulkStatusChange({ status: "confirmed" }, "packed", canCancel).outcome).toBe("reject");
		expect(checkBulkStatusChange({ status: "confirmed", dispatchVideoUrl: "https://v" }, "packed", canCancel).outcome).toBe("apply");
		expect(checkBulkStatusChange({ status: "packed", missingSerialLines: ["iPhone 13"] }, "dispatched", canCancel)).toEqual({
			outcome: "reject",
			reason: "Enter an IMEI / serial for every unit before dispatching: iPhone 13.",
		});
		expect(checkBulkStatusChange({ status: "confirmed" }, "cancelled", { canCancel: false }).outcome).toBe("reject");
		expect(checkBulkStatusChange({ status: "confirmed" }, "cancelled", canCancel).outcome).toBe("apply");
	});
});

describe("bulk input", () => {
	it("accepts only the bulk targets", () => {
		expect(isBulkStatusTarget("packed")).toBe(true);
		expect(isBulkStatusTarget("refunded")).toBe(false);
	});

	it("dedupes and caps ids", () => {
		const valid = (id: string) => /^[a-f0-9]{24}$/.test(id);
		const id = "a".repeat(24);
		expect(readBulkOrderIds([id, id, "bad", 3], valid)).toEqual([id]);
		expect(readBulkOrderIds([], valid)).toBeNull();
		expect(readBulkOrderIds("x", valid)).toBeNull();
		const many = Array.from({ length: BULK_ORDER_LIMIT + 1 }, (_, index) => index.toString(16).padStart(24, "0"));
		expect(readBulkOrderIds(many, valid)).toBeNull();
	});
});
