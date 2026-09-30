/**
 * Admin order status rules — the single source for every staff status writer
 * (`PUT /api/orders/[id]` and `POST /api/orders/bulk-status`), so a bulk run
 * can never do something the order screen would refuse:
 *
 *   - `canTransitionOrderStatus` (shared lifecycle matrix: terminal states,
 *     COD confirmation, post-dispatch doors).
 *   - Fulfillment moves one step at a time, a closed order never re-enters it,
 *     and nothing moves backwards once dispatched.
 *   - `packed` needs a dispatch video; `dispatched` needs every required
 *     IMEI / serial (the caller passes the lines still missing one).
 *   - `returned` only from dispatched / delivered, with a reason; return to
 *     origin only for a dispatched (never delivered) parcel.
 *   - `refunded` only once recorded refunds cover everything paid.
 *   - `cancelled` needs `order_cancel`, `refunded` needs `order_refund`.
 *
 * Pure (no DB) so it is unit-tested; callers load the order, compute the
 * missing-serial lines and do the atomic claim.
 */
import type { OrderReturnReason } from "@store/db";
import { canTransitionOrderStatus, formatPrice, summarizeOrderMoney } from "@store/shared";

/** The fulfillment path; both unconfirmed states sit at step 0. */
const FULFILLMENT_STEP: Readonly<Record<string, number>> = {
	"pending-payment": 0,
	"awaiting-confirmation": 0,
	confirmed: 1,
	packed: 2,
	dispatched: 3,
	delivered: 4,
};
const DISPATCHED_STEP = 3;

interface AmountCarrier {
	amount: number;
}

export interface AdminStatusOrderSnapshot {
	status: string;
	dispatchVideoUrl?: string | null;
	totals?: { totalRupees?: number } | null;
	payments?: ReadonlyArray<AmountCarrier> | null;
	refunds?: ReadonlyArray<AmountCarrier> | null;
}

export interface AdminStatusChangeInput {
	permissions: { canCancel: boolean; canRefund: boolean };
	/** Dispatch video sent with the same request (overrides the stored one). */
	dispatchVideoUrl?: string;
	/** Parsed return reason (`null` when missing / invalid); only read for `returned`. */
	returnReason?: OrderReturnReason | null;
	/** Product names of required lines still missing IMEI / serials; only read for `dispatched`. */
	missingSerialLines?: readonly string[];
}

export type AdminStatusChangeResult =
	| { outcome: "apply"; returnReason?: OrderReturnReason }
	| { outcome: "unchanged"; reason: string }
	/** `forbidden` → HTTP 403 (missing permission); `invalid` → HTTP 400. */
	| { outcome: "reject"; kind: "invalid" | "forbidden"; reason: string };

function invalid(reason: string): AdminStatusChangeResult {
	return { outcome: "reject", kind: "invalid", reason };
}

export function validateAdminStatusChange(order: AdminStatusOrderSnapshot, nextStatus: string, input: AdminStatusChangeInput): AdminStatusChangeResult {
	if (order.status === nextStatus) {
		return { outcome: "unchanged", reason: `Already ${nextStatus}.` };
	}

	const from = FULFILLMENT_STEP[order.status];
	const to = FULFILLMENT_STEP[nextStatus];
	if (to !== undefined) {
		if (from === undefined) {
			return invalid("A closed order cannot re-enter the fulfillment path.");
		}
		if (to > from + 1) {
			return invalid("Fulfillment status can only move forward one step at a time.");
		}
		if (from >= DISPATCHED_STEP && to < from) {
			return invalid("Status cannot be moved backward once dispatched.");
		}
	}
	if (nextStatus === "returned" && order.status !== "delivered" && order.status !== "dispatched") {
		return invalid("Only dispatched or delivered orders can be marked returned.");
	}
	if (!canTransitionOrderStatus(order.status, nextStatus)) {
		return invalid(`An order can't move from ${order.status} to ${nextStatus}.`);
	}

	if (nextStatus === "cancelled" && !input.permissions.canCancel) {
		return { outcome: "reject", kind: "forbidden", reason: "You do not have permission to cancel orders." };
	}
	if (nextStatus === "refunded" && !input.permissions.canRefund) {
		return { outcome: "reject", kind: "forbidden", reason: "You do not have permission to refund orders." };
	}

	if (nextStatus === "packed") {
		const video = input.dispatchVideoUrl?.trim() || order.dispatchVideoUrl?.trim();
		if (!video) {
			return invalid("Add a dispatch video before marking the order packed.");
		}
	}
	if (nextStatus === "dispatched" && (input.missingSerialLines?.length ?? 0) > 0) {
		return invalid(`Enter an IMEI / serial for every unit before dispatching: ${input.missingSerialLines!.join(", ")}.`);
	}
	if (nextStatus === "refunded") {
		// Refunded only once refunds recorded on the order cover every rupee paid.
		const money = summarizeOrderMoney({ totalRupees: order.totals?.totalRupees ?? 0, payments: order.payments, refunds: order.refunds });
		if (money.refundedRupees < money.paidRupees) {
			return invalid(`Record refunds for the remaining ${formatPrice(money.netPaidRupees)} first — a partial refund keeps the order's status.`);
		}
	}
	if (nextStatus === "returned") {
		if (!input.returnReason) {
			return invalid("Choose why the order came back: return to origin (not delivered) or customer return.");
		}
		if (input.returnReason === "rto" && order.status !== "dispatched") {
			return invalid("Return to origin applies only to dispatched orders that were never delivered.");
		}
		return { outcome: "apply", returnReason: input.returnReason };
	}
	return { outcome: "apply" };
}
