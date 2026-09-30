/**
 * Order statuses a signed-in customer may cancel without staff help.
 *
 * Only unpaid, unconfirmed orders qualify (awaiting bank transfer / COD
 * advance, or a COD order staff haven't confirmed yet) — once staff confirm
 * an order the customer has to message us so a paid or in-preparation order
 * is never cancelled without a human seeing it.
 */
export const CUSTOMER_CANCELLABLE_ORDER_STATUSES = ["pending-payment", "awaiting-confirmation"] as const;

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
 *   - `dispatched` may only become `delivered` or `returned` (RTO).
 *   - `returned` can only be reached from `dispatched` or `delivered`.
 */
const TERMINAL_ORDER_STATUSES = ["cancelled", "refunded"] as const;

const POST_DELIVERY_NEXT_STATUSES: Readonly<Record<string, readonly string[]>> = {
	// A shipped parcel is either delivered or comes back (return-to-origin) —
	// it can't be cancelled (and auto-restocked) while it is with the courier.
	dispatched: ["delivered", "returned"],
	delivered: ["returned", "refunded"],
	returned: ["refunded"],
};

/**
 * Statuses that hold reserved stock *before* staff confirm the order — each
 * carries a `reservationExpiresAt` and is auto-cancelled by the expiry cron:
 *
 *   - `pending-payment`       — bank transfer (or a COD advance) not yet received.
 *   - `awaiting-confirmation` — cash-on-delivery order waiting for staff to
 *                               confirm it with the customer (call / WhatsApp).
 *
 * Also the statuses counted by the storefront's open-order cap.
 */
export const UNCONFIRMED_ORDER_STATUSES = ["pending-payment", "awaiting-confirmation"] as const;

export function isUnconfirmedOrderStatus(status: string): boolean {
	return (UNCONFIRMED_ORDER_STATUSES as readonly string[]).includes(status);
}

/**
 * COD confirmation step: `awaiting-confirmation` can only be confirmed or
 * cancelled, and is only ever entered at placement (never by a transition).
 */
const COD_CONFIRMATION_NEXT_STATUSES: Readonly<Record<string, readonly string[]>> = {
	"awaiting-confirmation": ["confirmed", "cancelled"],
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
	const codConfirmation = COD_CONFIRMATION_NEXT_STATUSES[from];
	if (codConfirmation) {
		return codConfirmation.includes(to);
	}
	if (to === "awaiting-confirmation") {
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
