import { describe, expect, it } from "vitest";

import {
	canTransitionReturnRequest,
	formatReturnRequestReference,
	isOpenReturnRequestStatus,
	nextReturnRequestStatuses,
	remainingClaimableQuantity,
	resolveReturnWindow,
	RETURN_REQUEST_STATUSES,
} from "./returnRequests";

describe("return request state machine", () => {
	const allowed: Record<string, string[]> = {
		requested: ["approved", "rejected"],
		approved: ["received"],
		rejected: ["closed"],
		received: ["refunded", "replaced", "repaired"],
		refunded: ["closed"],
		replaced: ["closed"],
		repaired: ["closed"],
		closed: [],
	};

	for (const from of RETURN_REQUEST_STATUSES) {
		for (const to of RETURN_REQUEST_STATUSES) {
			const expected = allowed[from]?.includes(to) ?? false;
			it(`${from} → ${to} is ${expected ? "allowed" : "blocked"}`, () => {
				expect(canTransitionReturnRequest(from, to)).toBe(expected);
			});
		}
	}

	it("rejects unknown statuses", () => {
		expect(canTransitionReturnRequest("requested", "teleported")).toBe(false);
		expect(canTransitionReturnRequest("mystery", "approved")).toBe(false);
	});

	it("lists next steps and open statuses", () => {
		expect(nextReturnRequestStatuses("received")).toEqual(["refunded", "replaced", "repaired"]);
		expect(isOpenReturnRequestStatus("approved")).toBe(true);
		expect(isOpenReturnRequestStatus("closed")).toBe(false);
	});
});

describe("resolveReturnWindow", () => {
	const deliveredAt = new Date("2026-09-01T10:00:00Z");

	it("requires delivery first", () => {
		expect(resolveReturnWindow({ type: "return", deliveredAt: null, moneybackDays: 15, warrantyDays: 90 }).eligible).toBe(false);
	});

	it("uses moneyback days for returns and exchanges", () => {
		expect(resolveReturnWindow({ type: "return", deliveredAt, now: new Date("2026-09-15T10:00:00Z"), moneybackDays: 15, warrantyDays: 90 }).eligible).toBe(true);
		expect(resolveReturnWindow({ type: "exchange", deliveredAt, now: new Date("2026-09-17T10:00:00Z"), moneybackDays: 15, warrantyDays: 90 }).eligible).toBe(false);
	});

	it("uses the item's warranty days for warranty claims", () => {
		expect(resolveReturnWindow({ type: "warranty", deliveredAt, now: new Date("2026-11-01T10:00:00Z"), moneybackDays: 15, warrantyDays: 90 }).eligible).toBe(true);
		expect(resolveReturnWindow({ type: "warranty", deliveredAt, now: new Date("2026-12-15T10:00:00Z"), moneybackDays: 15, warrantyDays: 90 }).eligible).toBe(false);
	});

	it("treats a zero-day window as not offered", () => {
		const result = resolveReturnWindow({ type: "warranty", deliveredAt, now: deliveredAt, moneybackDays: 15, warrantyDays: 0 });
		expect(result).toEqual({ eligible: false, reason: "This item has no warranty." });
	});

	it("returns the closing time when eligible", () => {
		const result = resolveReturnWindow({ type: "return", deliveredAt, now: deliveredAt, moneybackDays: 15, warrantyDays: 0 });
		expect(result.eligible && result.closesAt.toISOString()).toBe("2026-09-16T10:00:00.000Z");
	});
});

describe("remainingClaimableQuantity", () => {
	it("subtracts units already claimed and floors at zero", () => {
		expect(remainingClaimableQuantity(2, [])).toBe(2);
		expect(remainingClaimableQuantity(2, [1])).toBe(1);
		expect(remainingClaimableQuantity(2, [1, 2])).toBe(0);
	});
});

describe("formatReturnRequestReference", () => {
	it("uses the id tail", () => {
		expect(formatReturnRequestReference("65f0c0ffee00112233abcdef")).toBe("RR-ABCDEF");
	});
});
