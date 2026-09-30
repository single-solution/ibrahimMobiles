/**
 * One-line payment status for the customer order summary (pure — tested).
 * Legacy online-card orders (`card`, checkout removed) still read sensibly.
 */

import { formatPrice } from "@store/shared";

export interface PaymentLineInput {
	payment: string;
	status: string;
	totalRupees: number;
	/** Still owed (from the payments ledger); falls back to the total when unknown. */
	balanceDueRupees?: number;
	refundedRupees?: number;
	hasPaymentProof?: boolean;
}

export function describeCustomerPaymentLine(input: PaymentLineInput): string {
	const methodLabel = input.payment === "cod" ? "Cash on delivery" : input.payment === "bank-transfer" ? "Bank transfer" : "Online payment";
	if (input.status === "refunded") {
		const refunded = input.refundedRupees && input.refundedRupees > 0 ? input.refundedRupees : input.totalRupees;
		return `Refunded — ${formatPrice(refunded)} returned to you`;
	}
	if (input.status === "cancelled") {
		return `${methodLabel} · order cancelled`;
	}
	if (input.payment === "cod") {
		const due = input.balanceDueRupees ?? input.totalRupees;
		return due > 0 ? `Cash on delivery — pay ${formatPrice(due)} when you receive it` : "Paid in cash on delivery";
	}
	if (input.status === "pending-payment") {
		if (input.payment === "bank-transfer") {
			return input.hasPaymentProof ? "Bank transfer — screenshot received, verifying" : "Bank transfer — upload your screenshot or send it on WhatsApp";
		}
		return "Payment pending — message us to complete it";
	}
	return input.payment === "bank-transfer" ? "Paid by bank transfer" : "Paid online";
}
