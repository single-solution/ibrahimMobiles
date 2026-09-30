/**
 * Which orders count as a sale — the single definition shared by every
 * revenue, units-sold, lifetime-spend and "orders" KPI in both apps.
 *
 * An order is revenue once staff have accepted it (`confirmed`) and stays
 * revenue while it is fulfilled (`packed`, `dispatched`) and after it lands
 * (`delivered`). Everything else is excluded:
 *
 *   - `pending-payment` — unpaid bank transfer, may still expire.
 *   - `awaiting-confirmation` — COD order not yet confirmed by staff.
 *   - `cancelled`, `refunded`, `returned` — money never kept.
 *
 * Partial refunds recorded on a revenue order (`Order.refunds[]`) are
 * subtracted, so "sales" is always net of money handed back. Orders written
 * before `refunds[]` existed simply have nothing to subtract.
 */

export const REVENUE_STATUSES = ["confirmed", "packed", "dispatched", "delivered"] as const;

export type RevenueStatus = (typeof REVENUE_STATUSES)[number];

const REVENUE_STATUS_SET: ReadonlySet<string> = new Set(REVENUE_STATUSES);

export function isRevenueStatus(status: string | null | undefined): status is RevenueStatus {
	return typeof status === "string" && REVENUE_STATUS_SET.has(status);
}

/** A refund entry as stored on an order (`Order.refunds[].amount`, whole rupees). */
export interface OrderRefundLike {
	amount?: number | null;
}

export interface RevenueOrderLike {
	status: string;
	totals?: { totalRupees?: number | null } | null;
	refunds?: ReadonlyArray<OrderRefundLike> | null;
}

function refundAmount(refund: OrderRefundLike): number {
	const raw = refund.amount ?? 0;
	return Number.isFinite(raw) && (raw as number) > 0 ? (raw as number) : 0;
}

/** Sum of refunds recorded on an order (0 when the field is missing). */
export function orderRefundedRupees(order: Pick<RevenueOrderLike, "refunds">): number {
	if (!Array.isArray(order.refunds)) {
		return 0;
	}
	return order.refunds.reduce((total, refund) => total + refundAmount(refund), 0);
}

/**
 * Net revenue one order contributes: its total minus recorded refunds for a
 * revenue status (never below zero), otherwise 0.
 */
export function netOrderRevenueRupees(order: RevenueOrderLike): number {
	if (!isRevenueStatus(order.status)) {
		return 0;
	}
	const total = Number(order.totals?.totalRupees ?? 0);
	const safeTotal = Number.isFinite(total) ? total : 0;
	return Math.max(0, safeTotal - orderRefundedRupees(order));
}

// ── MongoDB aggregation helpers ─────────────────────────────────────────────
// Plain objects (no driver import) so both apps can drop them into pipelines.

/** `$match` fragment selecting revenue orders only. */
export function revenueStatusMatch(): { status: { $in: string[] } } {
	return { status: { $in: [...REVENUE_STATUSES] } };
}

/**
 * Aggregation expression for one order's refunded rupees. Guards a missing
 * `refunds` array and missing / negative amounts.
 */
export const ORDER_REFUNDED_RUPEES_EXPR = {
	$sum: {
		$map: {
			input: { $ifNull: ["$refunds", []] },
			as: "refund",
			in: { $max: [0, { $ifNull: ["$$refund.amount", 0] }] },
		},
	},
} as const;

/**
 * Aggregation expression for one order's net revenue — `totals.totalRupees`
 * minus refunds, floored at zero. Only meaningful after `revenueStatusMatch()`
 * (or inside a `$cond` on the status).
 */
export const ORDER_NET_REVENUE_EXPR = {
	$max: [0, { $subtract: [{ $ifNull: ["$totals.totalRupees", 0] }, ORDER_REFUNDED_RUPEES_EXPR] }],
} as const;

/** `$cond` that yields net revenue for revenue statuses and 0 otherwise — for mixed-status groups. */
export const ORDER_NET_REVENUE_IF_REVENUE_EXPR = {
	$cond: [{ $in: ["$status", [...REVENUE_STATUSES]] }, ORDER_NET_REVENUE_EXPR, 0],
} as const;
