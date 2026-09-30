/**
 * Order money records — payments received and refunds paid out.
 *
 * Every rupee that moves for an order is an entry on `Order.payments[]` or
 * `Order.refunds[]` (see packages/db/src/models/Order.ts). These helpers are
 * the single source of truth for the maths shown in admin, on invoices and on
 * the customer order page:
 *
 *   paid      = Σ payments.amount
 *   refunded  = Σ refunds.amount
 *   netPaid   = paid − refunded            (never negative)
 *   balance   = order total − netPaid      (never negative; what is still owed)
 *
 * Status rule: an order may become `refunded` only once refunds cover every
 * rupee paid (`isFullyRefunded`). A smaller refund keeps the order's status
 * and shows a "Partially refunded" badge instead.
 *
 * Client-safe (no DB, no Node APIs).
 */

import { formatCurrencyAmount, formatStoreDate } from "./storeLocale";

/** How money moved. `cash` covers COD collection and in-store payment. */
export const ORDER_MONEY_METHODS = ["bank-transfer", "cash", "other"] as const;
export type OrderMoneyMethod = (typeof ORDER_MONEY_METHODS)[number];

export const ORDER_MONEY_METHOD_LABELS: Readonly<Record<OrderMoneyMethod, string>> = {
	"bank-transfer": "Bank transfer",
	cash: "Cash",
	other: "Other",
};

/** Max characters for a payment/refund reference (bank ref, receipt no.). */
export const ORDER_MONEY_REFERENCE_MAX_LENGTH = 120;
/** Max characters for a payment note / refund reason. */
export const ORDER_MONEY_NOTE_MAX_LENGTH = 500;
/** Upper bound for one entry — guards against a typo adding zeros. */
export const ORDER_MONEY_MAX_AMOUNT_RUPEES = 100_000_000;

export function isOrderMoneyMethod(value: unknown): value is OrderMoneyMethod {
	return typeof value === "string" && (ORDER_MONEY_METHODS as readonly string[]).includes(value);
}

interface AmountCarrier {
	amount: number;
}

function sumAmounts(entries: ReadonlyArray<AmountCarrier> | undefined | null): number {
	if (!entries) {
		return 0;
	}
	let total = 0;
	for (const entry of entries) {
		const amount = Number(entry?.amount);
		if (Number.isFinite(amount) && amount > 0) {
			total += amount;
		}
	}
	return Math.round(total);
}

export interface OrderMoneySummary {
	paidRupees: number;
	refundedRupees: number;
	/** paid − refunded, floored at 0. */
	netPaidRupees: number;
	/** Order total − netPaid, floored at 0 — what the customer still owes. */
	balanceDueRupees: number;
	/** Most that can still be refunded (= netPaid). */
	refundableRupees: number;
	paymentState: "unpaid" | "partially-paid" | "paid";
	refundState: "none" | "partial" | "full";
}

export function summarizeOrderMoney(input: {
	totalRupees: number;
	payments?: ReadonlyArray<AmountCarrier> | null;
	refunds?: ReadonlyArray<AmountCarrier> | null;
}): OrderMoneySummary {
	const totalRupees = Math.max(0, Math.round(Number(input.totalRupees) || 0));
	const paidRupees = sumAmounts(input.payments);
	const refundedRupees = sumAmounts(input.refunds);
	const netPaidRupees = Math.max(0, paidRupees - refundedRupees);
	const balanceDueRupees = Math.max(0, totalRupees - paidRupees);
	const paymentState = paidRupees <= 0 ? "unpaid" : paidRupees >= totalRupees ? "paid" : "partially-paid";
	const refundState = refundedRupees <= 0 ? "none" : isFullyRefunded(paidRupees, refundedRupees) ? "full" : "partial";
	return { paidRupees, refundedRupees, netPaidRupees, balanceDueRupees, refundableRupees: netPaidRupees, paymentState, refundState };
}

/** netPaid = payments − refunds (never negative). */
export function netPaidRupees(payments: ReadonlyArray<AmountCarrier> | null | undefined, refunds: ReadonlyArray<AmountCarrier> | null | undefined): number {
	return Math.max(0, sumAmounts(payments) - sumAmounts(refunds));
}

/** True when refunds cover everything paid (and something was paid). */
export function isFullyRefunded(paidRupees: number, refundedRupees: number): boolean {
	return paidRupees > 0 && refundedRupees >= paidRupees;
}

/** Parse a rupee amount from a form / JSON body: positive whole rupees only. */
export function parseMoneyAmount(raw: unknown): number | { error: string } {
	const value = typeof raw === "string" ? Number(raw.trim()) : typeof raw === "number" ? raw : Number.NaN;
	if (!Number.isFinite(value) || value <= 0) {
		return { error: "Amount must be a positive number." };
	}
	if (!Number.isInteger(value)) {
		return { error: "Amount must be whole rupees." };
	}
	if (value > ORDER_MONEY_MAX_AMOUNT_RUPEES) {
		return { error: "Amount is too large." };
	}
	return value;
}

/** Validate a refund against what has been paid so far. */
export function validateRefundAmount(amountRupees: number, summary: Pick<OrderMoneySummary, "refundableRupees">): { ok: true } | { ok: false; error: string } {
	if (summary.refundableRupees <= 0) {
		return { ok: false, error: "Nothing has been paid on this order yet — record the payment before refunding it." };
	}
	if (amountRupees > summary.refundableRupees) {
		return { ok: false, error: `Refund can't exceed the amount still held (${formatCurrencyAmount(summary.refundableRupees)}).` };
	}
	return { ok: true };
}

export interface InvoiceMoneyRow {
	label: string;
	value: string;
	kind: "payment" | "refund" | "balance" | "net";
}

interface InvoiceMoneyEntry extends AmountCarrier {
	method?: string;
	recordedAt?: Date | string;
}

/**
 * Printable rows for the payments / refunds block on invoices (admin + customer).
 * Empty when nothing has been recorded, so invoices for legacy orders are unchanged.
 */
export function buildInvoiceMoneyRows(input: {
	totalRupees: number;
	payments?: ReadonlyArray<InvoiceMoneyEntry> | null;
	refunds?: ReadonlyArray<InvoiceMoneyEntry> | null;
	isCashOnDelivery?: boolean;
}): InvoiceMoneyRow[] {
	const payments = input.payments ?? [];
	const refunds = input.refunds ?? [];
	if (payments.length === 0 && refunds.length === 0) {
		return [];
	}
	const describe = (prefix: string, entry: InvoiceMoneyEntry) => {
		const method = isOrderMoneyMethod(entry.method) ? ORDER_MONEY_METHOD_LABELS[entry.method] : "";
		const date = entry.recordedAt ? formatStoreDate(entry.recordedAt, { day: "numeric", month: "short", year: "numeric" }) : "";
		return [prefix, method, date].filter(Boolean).join(" · ");
	};
	const rows: InvoiceMoneyRow[] = [
		...payments.map((entry) => ({ label: describe("Paid", entry), value: formatCurrencyAmount(entry.amount), kind: "payment" as const })),
		...refunds.map((entry) => ({ label: describe("Refunded", entry), value: `-${formatCurrencyAmount(entry.amount)}`, kind: "refund" as const })),
	];
	const summary = summarizeOrderMoney(input);
	if (summary.refundedRupees > 0) {
		rows.push({ label: "Net paid", value: formatCurrencyAmount(summary.netPaidRupees), kind: "net" });
	}
	if (summary.balanceDueRupees > 0) {
		rows.push({ label: input.isCashOnDelivery ? "Cash due on delivery" : "Balance due", value: formatCurrencyAmount(summary.balanceDueRupees), kind: "balance" });
	}
	return rows;
}
