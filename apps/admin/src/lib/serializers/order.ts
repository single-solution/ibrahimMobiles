import type { Types } from "mongoose";
import type { OrderAttributes, WithTimestamps } from "@store/db";
import { asArray, asNumber, asString, objectIdString, summarizeOrderMoney, toIsoDate } from "@store/shared";
import type { AdminOrder, AdminOrderSummary } from "@/types/models";

export type OrderLean = WithTimestamps<OrderAttributes> & { _id: Types.ObjectId };

const EMPTY_TOTALS = {
	subtotalRupees: 0,
	shippingRupees: 0,
	discountRupees: 0,
	paymentSurchargeRupees: 0,
	totalRupees: 0,
};

export function summariseOrder(order: OrderLean): AdminOrderSummary {
	const items = asArray<OrderLean["items"][number]>(order?.items);
	const totals = order?.totals ?? EMPTY_TOTALS;
	const customer = order?.customerSnapshot ?? {
		name: "Customer",
		phoneNumber: "",
		city: "",
	};
	return {
		id: objectIdString(order?._id),
		orderNumber: asString(order?.orderNumber),
		customer: {
			id: objectIdString(order?.customerId),
			name: asString(customer?.name, "Customer"),
			phoneNumber: asString(customer?.phoneNumber),
			city: asString(customer?.city),
		},
		status: order?.status,
		totalRupees: asNumber(totals?.totalRupees),
		itemCount: items.reduce((sum, line) => sum + asNumber(line?.quantity), 0),
		payment: order?.payment,
		delivery: order?.delivery,
		placedAt: toIsoDate(order?.placedAt),
	};
}

type PaymentRecordLean = NonNullable<OrderLean["payments"]>[number];
type RefundRecordLean = NonNullable<OrderLean["refunds"]>[number];

/** Payments / refunds ledger + money summary + COD fields for the admin order DTO. */
export function toOrderMoneyResponse(order: OrderLean): Pick<AdminOrder, "payments" | "refunds" | "money" | "codAdvanceRupees" | "returnReason"> {
	const payments = asArray<PaymentRecordLean>(order?.payments);
	const refunds = asArray<RefundRecordLean>(order?.refunds);
	return {
		payments: payments.map((entry, index) => ({
			id: objectIdString(entry?._id) || `p${index}`,
			amount: asNumber(entry?.amount),
			method: entry?.method ?? "other",
			reference: entry?.reference || undefined,
			proofUrl: entry?.proofUrl || undefined,
			note: entry?.note || undefined,
			recordedByName: entry?.recordedByName || undefined,
			recordedAt: toIsoDate(entry?.recordedAt),
		})),
		refunds: refunds.map((entry, index) => ({
			id: objectIdString(entry?._id) || `r${index}`,
			amount: asNumber(entry?.amount),
			method: entry?.method ?? "other",
			reference: entry?.reference || undefined,
			reason: asString(entry?.reason),
			returnRequestId: entry?.returnRequestId ? objectIdString(entry.returnRequestId) : undefined,
			recordedByName: entry?.recordedByName || undefined,
			recordedAt: toIsoDate(entry?.recordedAt),
		})),
		money: summarizeOrderMoney({ totalRupees: asNumber(order?.totals?.totalRupees), payments, refunds }),
		codAdvanceRupees: asNumber(order?.codAdvanceRupees),
		returnReason: order?.returnReason,
	};
}

export function toOrderResponse(order: OrderLean): AdminOrder {
	const items = asArray<OrderLean["items"][number]>(order?.items);
	const totals = order?.totals ?? EMPTY_TOTALS;
	return {
		...summariseOrder(order),
		items: items.map((line) => ({
			id: objectIdString(line?._id),
			productId: objectIdString(line?.productId),
			variantId: objectIdString(line?.variantId),
			productName: asString(line?.productName),
			variantSummary: asString(line?.variantSummary),
			unitPriceRupees: asNumber(line?.unitPriceRupees),
			quantity: asNumber(line?.quantity),
			warrantyDays: typeof line?.warrantyDays === "number" ? line.warrantyDays : undefined,
			gradeLabel: line?.gradeLabel || undefined,
			imageUrl: line?.imageUrl || undefined,
			productSlug: line?.productSlug || undefined,
			categorySlug: line?.categorySlug || undefined,
			serials: asArray<string>(line?.serials).filter((serial) => typeof serial === "string" && serial.length > 0),
		})),
		totals: {
			subtotalRupees: asNumber(totals?.subtotalRupees),
			shippingRupees: asNumber(totals?.shippingRupees),
			discountRupees: asNumber(totals?.discountRupees),
			paymentSurchargeRupees: asNumber(totals?.paymentSurchargeRupees),
			totalRupees: asNumber(totals?.totalRupees),
		},
		address: order?.address
			? {
					recipientName: asString(order.address?.recipientName),
					phoneNumber: asString(order.address?.phoneNumber),
					city: asString(order.address?.city),
					area: order.address?.area,
					street: order.address?.street,
					postalCode: order.address?.postalCode,
				}
			: undefined,
		timeline: asArray<NonNullable<OrderLean["timeline"]>[number]>(order?.timeline).map((entry) => ({
			id: objectIdString(entry?._id),
			status: entry?.status,
			occurredAt: toIsoDate(entry?.occurredAt),
			note: entry?.note,
		})),
		trackingNote: order?.trackingNote,
		dispatchVideoUrl: order?.dispatchVideoUrl || undefined,
		courier: order?.courier || undefined,
		trackingNumber: order?.trackingNumber || undefined,
		paymentProof: order?.paymentProof?.url
			? { url: order.paymentProof.url, reference: order.paymentProof.reference || undefined, uploadedAt: toIsoDate(order.paymentProof.uploadedAt) }
			: undefined,
		estimatedDeliveryAt: order?.estimatedDeliveryAt ? toIsoDate(order.estimatedDeliveryAt) : undefined,
		pointsEarned: order?.pointsEarned ?? 0,
		pointsRedeemed: order?.pointsRedeemed ?? 0,
		...toOrderMoneyResponse(order),
		createdAt: toIsoDate(order?.createdAt),
		updatedAt: toIsoDate(order?.updatedAt),
	};
}
