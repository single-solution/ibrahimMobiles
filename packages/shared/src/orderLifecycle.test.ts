import { describe, expect, it } from "vitest";

import { canTransitionOrderStatus, CUSTOMER_CANCELLABLE_ORDER_STATUSES, isCustomerCancellableOrderStatus, isTerminalOrderStatus } from "./orderLifecycle";

const STATUSES = ["pending-payment", "awaiting-confirmation", "confirmed", "packed", "dispatched", "delivered", "cancelled", "refunded", "returned"] as const;
type Status = (typeof STATUSES)[number];

/** Expected allowed targets per source status (the fulfillment step rules live in the admin route). */
const ALLOWED: Record<Status, Status[]> = {
	"pending-payment": ["confirmed", "packed", "dispatched", "delivered", "cancelled", "refunded"],
	"awaiting-confirmation": ["confirmed", "cancelled"],
	confirmed: ["pending-payment", "packed", "dispatched", "delivered", "cancelled", "refunded"],
	packed: ["pending-payment", "confirmed", "dispatched", "delivered", "cancelled", "refunded"],
	dispatched: ["delivered", "returned"],
	delivered: ["returned", "refunded"],
	cancelled: [],
	refunded: [],
	returned: ["refunded"],
};

describe("canTransitionOrderStatus", () => {
	for (const from of STATUSES) {
		for (const to of STATUSES) {
			const expected = ALLOWED[from].includes(to);
			it(`${from} → ${to} is ${expected ? "allowed" : "blocked"}`, () => {
				expect(canTransitionOrderStatus(from, to)).toBe(expected);
			});
		}
	}

	it("treats unknown statuses like non-terminal ones but never allows returned", () => {
		expect(canTransitionOrderStatus("mystery", "cancelled")).toBe(true);
		expect(canTransitionOrderStatus("mystery", "returned")).toBe(false);
	});
});

describe("terminal and customer-cancel helpers", () => {
	it("marks cancelled and refunded as terminal", () => {
		expect(STATUSES.filter(isTerminalOrderStatus)).toEqual(["cancelled", "refunded"]);
	});

	it("lets customers cancel only unpaid orders", () => {
		expect(CUSTOMER_CANCELLABLE_ORDER_STATUSES).toEqual(["pending-payment", "awaiting-confirmation"]);
		expect(isCustomerCancellableOrderStatus("pending-payment")).toBe(true);
		expect(isCustomerCancellableOrderStatus("awaiting-confirmation")).toBe(true);
		expect(isCustomerCancellableOrderStatus("confirmed")).toBe(false);
		expect(isCustomerCancellableOrderStatus("delivered")).toBe(false);
	});
});
