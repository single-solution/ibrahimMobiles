/**
 * Order payment / refund ledger writes (review A22).
 *
 * `Order.payments[]` and `Order.refunds[]` are append-only. Refunds are
 * guarded atomically: the push only lands when the order still holds at least
 * the refund amount (Σ payments − Σ refunds ≥ amount), so two staff refunding
 * at once can never pay out more than was received.
 *
 * When refunds reach everything paid, the order moves to `refunded` through
 * the normal transition pipeline (stock / offer usage / loyalty side effects)
 * — but only if the lifecycle allows it from the current status. Partial
 * refunds leave the status alone; the UI shows "Partially refunded".
 */

import mongoose, { type Types } from "mongoose";

import { canTransitionOrderStatus, isFullyRefunded, logger, summarizeOrderMoney, type OrderMoneyMethod } from "@store/shared";

import { Order, type OrderDoc, type OrderStatus } from "./models";
import { claimOrderStatusTransition } from "./orderStatusClaim";
import type { StockLine } from "./inventory";
import { applyOrderTransition } from "./orderTransitions";

export interface MoneyActor {
	/** Staff user id; non-ObjectId ids (e.g. "system") are not stored. */
	id: string;
	name: string;
}

function actorFields(actor: MoneyActor) {
	return {
		...(mongoose.isValidObjectId(actor.id) ? { recordedBy: new mongoose.Types.ObjectId(actor.id) } : {}),
		recordedByName: actor.name.slice(0, 160),
	};
}

function optionalTrimmed(value: string | undefined, max: number): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed.slice(0, max) : undefined;
}

export interface RecordOrderPaymentInput {
	orderId: Types.ObjectId | string;
	amount: number;
	method: OrderMoneyMethod;
	reference?: string;
	proofUrl?: string;
	note?: string;
	actor: MoneyActor;
}

/** Append a payment record. Returns the updated order, or null when it doesn't exist. */
export async function recordOrderPayment(input: RecordOrderPaymentInput): Promise<OrderDoc | null> {
	return Order.findOneAndUpdate(
		{ _id: input.orderId },
		{
			$push: {
				payments: {
					amount: input.amount,
					method: input.method,
					reference: optionalTrimmed(input.reference, 120),
					proofUrl: optionalTrimmed(input.proofUrl, 1000),
					note: optionalTrimmed(input.note, 500),
					...actorFields(input.actor),
					recordedAt: new Date(),
				},
			},
		},
		{ new: true, runValidators: true },
	);
}

export interface RecordOrderRefundInput {
	orderId: Types.ObjectId | string;
	amount: number;
	method: OrderMoneyMethod;
	reference?: string;
	reason: string;
	returnRequestId?: Types.ObjectId | string;
	actor: MoneyActor;
}

export type RecordOrderRefundResult =
	| {
			ok: true;
			order: OrderDoc;
			fullyRefunded: boolean;
			previousStatus: OrderStatus;
			statusChanged: boolean;
			/** Stock the move to `refunded` returned to the pool — feed to `dispatchStockAlertsForReleasedStock` from `after()`. */
			releasedStock: StockLine[];
	  }
	| { ok: false; error: "not-found" | "exceeds-paid" };

/**
 * Append a refund record if the order still holds at least `amount`, then
 * move it to `refunded` when refunds now cover everything paid.
 */
export async function recordOrderRefund(input: RecordOrderRefundInput): Promise<RecordOrderRefundResult> {
	const updated = await Order.findOneAndUpdate(
		{
			_id: input.orderId,
			// Σ payments − Σ refunds ≥ amount, evaluated inside the write.
			$expr: { $gte: [{ $subtract: [{ $sum: "$payments.amount" }, { $sum: "$refunds.amount" }] }, input.amount] },
		},
		{
			$push: {
				refunds: {
					amount: input.amount,
					method: input.method,
					reference: optionalTrimmed(input.reference, 120),
					reason: input.reason.trim().slice(0, 500),
					...(input.returnRequestId && mongoose.isValidObjectId(input.returnRequestId) ? { returnRequestId: new mongoose.Types.ObjectId(String(input.returnRequestId)) } : {}),
					...actorFields(input.actor),
					recordedAt: new Date(),
				},
			},
		},
		{ new: true, runValidators: true },
	);
	if (!updated) {
		const exists = await Order.exists({ _id: input.orderId });
		return { ok: false, error: exists ? "exceeds-paid" : "not-found" };
	}

	const previousStatus = updated.status;
	const summary = summarizeOrderMoney({ totalRupees: updated.totals?.totalRupees ?? 0, payments: updated.payments, refunds: updated.refunds });
	const fullyRefunded = isFullyRefunded(summary.paidRupees, summary.refundedRupees);
	if (!fullyRefunded || !canTransitionOrderStatus(previousStatus, "refunded")) {
		return { ok: true, order: updated, fullyRefunded, previousStatus, statusChanged: false, releasedStock: [] };
	}

	const claimed = await claimOrderStatusTransition({
		orderId: updated._id,
		fromStatuses: [previousStatus],
		toStatus: "refunded",
		timelineNote: "Refunded in full.",
	});
	if (!claimed) {
		// Someone moved the order meanwhile — the refund record stands; staff can set the status by hand.
		logger.info({ orderNumber: updated.orderNumber }, "Full refund recorded but status claim lost a race");
		return { ok: true, order: updated, fullyRefunded, previousStatus, statusChanged: false, releasedStock: [] };
	}
	const transition = await applyOrderTransition({ order: claimed, previousStatus, nextStatus: "refunded", actor: { id: input.actor.id } });
	return { ok: true, order: claimed, fullyRefunded, previousStatus, statusChanged: true, releasedStock: transition.releasedStock };
}
