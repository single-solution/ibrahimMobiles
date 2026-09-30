/**
 * Order statuses a signed-in customer may cancel without staff help.
 *
 * Only unpaid, unconfirmed orders qualify — once staff confirm an order (COD
 * placement, verified bank transfer) the customer has to message us so a
 * paid or in-preparation order is never cancelled without a human seeing it.
 */
export const CUSTOMER_CANCELLABLE_ORDER_STATUSES = ["pending-payment"] as const;

export type CustomerCancellableOrderStatus = (typeof CUSTOMER_CANCELLABLE_ORDER_STATUSES)[number];

export function isCustomerCancellableOrderStatus(status: string): status is CustomerCancellableOrderStatus {
	return (CUSTOMER_CANCELLABLE_ORDER_STATUSES as readonly string[]).includes(status);
}

/**
 * Terminal / post-delivery transition rules shared by every status writer.
 *
 * The fulfillment path (pending-payment → confirmed → packed → dispatched →
 * delivered) keeps its own step rules in the admin route; this map only
 * closes the doors that must never open regardless of caller:
 *
 *   - `cancelled` and `refunded` are final.
 *   - `returned` may only become `refunded` (money back after a return).
 *   - `delivered` may only become `returned` or `refunded`.
 *   - `returned` can only be reached from `delivered`.
 */
const TERMINAL_ORDER_STATUSES = ["cancelled", "refunded"] as const;

const POST_DELIVERY_NEXT_STATUSES: Readonly<Record<string, readonly string[]>> = {
	delivered: ["returned", "refunded"],
	returned: ["refunded"],
};

export function isTerminalOrderStatus(status: string): boolean {
	return (TERMINAL_ORDER_STATUSES as readonly string[]).includes(status);
}

/** True when moving an order from `from` to `to` is allowed by the lifecycle rules above. */
export function canTransitionOrderStatus(from: string, to: string): boolean {
	if (from === to) {
		return false;
	}
	if (isTerminalOrderStatus(from)) {
		return false;
	}
	const postDelivery = POST_DELIVERY_NEXT_STATUSES[from];
	if (postDelivery) {
		return postDelivery.includes(to);
	}
	if (to === "returned") {
		return false;
	}
	return true;
}
