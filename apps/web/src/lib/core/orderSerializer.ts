/**
 * DB → public storefront order shape.
 *
 * The customer never needs admin-only fields like `customerId`, internal
 * gateway references, agent notes, etc. This serializer also maps the raw
 * DB statuses ("pending-payment", "dispatched", …) to friendlier labels
 * the UI uses.
 */

import type { OrderAttributes, OrderStatus, OrderTimelineEntryAttributes } from "@store/db";
import { asArray, asNumber, asString, objectIdString, summarizeOrderMoney, toIsoDate, toMillis, type OrderMoneyMethod, type OrderMoneySummary } from "@store/shared";

interface OrderItem {
	id: string;
	productName: string;
	variantSummary: string;
	unitPriceRupees: number;
	quantity: number;
	/** Placement snapshots — absent on legacy orders. */
	imageUrl?: string;
	/** Storefront PDP path (`/{category}/{product}`) when the snapshot has both slugs. */
	productHref?: string;
	gradeLabel?: string;
	warrantyDays?: number;
	/** IMEI / serial per unit, recorded by the store when packing. */
	serials: string[];
}

interface OrderTotals {
	subtotalRupees: number;
	shippingRupees: number;
	discountRupees: number;
	paymentSurchargeRupees: number;
	totalRupees: number;
	itemCount: number;
}

export interface OrderTimelineEntry {
	status: OrderStatus;
	label: string;
	description: string;
	occurredAt: string;
}

/** Customer-safe view of one payment / refund record (no staff names, notes or proof links). */
export interface OrderMoneyEntry {
	id: string;
	amount: number;
	method: OrderMoneyMethod;
	recordedAt: string;
}

export interface Order {
	id: string;
	orderNumber: string;
	placedAt: string;
	status: OrderStatus;
	/** Customer-facing label — "On the way", "Awaiting payment", etc. */
	statusLabel: string;
	items: OrderItem[];
	delivery: OrderAttributes["delivery"];
	payment: OrderAttributes["payment"];
	customerName: string;
	customerPhone: string;
	city: string;
	address?: {
		recipientName: string;
		phoneNumber: string;
		city: string;
		area?: string;
		street?: string;
		postalCode?: string;
	};
	totals: OrderTotals;
	timeline: OrderTimelineEntry[];
	trackingNote?: string;
	dispatchVideoUrl?: string;
	/** Courier slug — resolve name + tracking link with `resolveOrderTracking` and the `couriersJson` setting. */
	courier?: string;
	trackingNumber?: string;
	/** Bank-transfer screenshot the customer uploaded. */
	paymentProof?: { url: string; reference?: string; uploadedAt: string };
	estimatedDeliveryAt?: string;
	pointsEarned: number;
	pointsRedeemed: number;
	/** COD advance due by bank transfer before dispatch (0 when none). */
	codAdvanceRupees: number;
	payments: OrderMoneyEntry[];
	refunds: OrderMoneyEntry[];
	money: OrderMoneySummary;
	/** When the order was delivered (latest `delivered` timeline entry) — anchors return/warranty windows. */
	deliveredAt?: string;
}

function toMoneyEntries(entries: ReadonlyArray<{ _id?: unknown; amount?: number; method?: OrderMoneyMethod; recordedAt?: Date }> | undefined): OrderMoneyEntry[] {
	return asArray<{ _id?: unknown; amount?: number; method?: OrderMoneyMethod; recordedAt?: Date }>(entries).map((entry, index) => ({
		id: objectIdString(entry?._id) || String(index),
		amount: asNumber(entry?.amount),
		method: entry?.method ?? "other",
		recordedAt: toIsoDate(entry?.recordedAt),
	}));
}

/** Pretty status label shown to customers. */
function resolveOrderStatusLabel(status: OrderStatus, payment: OrderAttributes["payment"]): string {
	if (status === "pending-payment" && payment === "cod") {
		return "Awaiting advance payment";
	}
	if (status === "pending-payment" && payment === "bank-transfer") {
		return "Awaiting bank transfer";
	}
	if (status === "pending-payment" && payment === "card") {
		return "Awaiting card payment";
	}
	return ORDER_STATUS_LABEL[status] ?? status;
}

/** Short description shown next to a timeline entry. */
function resolveTimelineDescription(status: OrderStatus, payment: OrderAttributes["payment"], note?: string): string {
	const trimmedNote = note?.trim();
	if (trimmedNote) {
		return trimmedNote;
	}
	if (status === "pending-payment" && payment === "bank-transfer") {
		return "Transfer the amount and send your payment screenshot on WhatsApp.";
	}
	if (status === "pending-payment" && payment === "card") {
		return "Complete card payment online to confirm your order.";
	}
	if (status === "pending-payment" && payment === "cod") {
		return "Pay the advance by bank transfer and send the screenshot on WhatsApp — the rest is paid in cash on delivery.";
	}
	if (status === "confirmed" && payment === "cod") {
		return "We're preparing your order. Pay cash when you receive it.";
	}
	if (status === "confirmed" && payment === "bank-transfer") {
		return "Bank transfer received — we're packing your order.";
	}
	if (status === "confirmed" && payment === "card") {
		return "Card payment received — we're packing your order.";
	}
	return TIMELINE_DESCRIPTION[status] || "";
}

const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
	"pending-payment": "Awaiting payment",
	"awaiting-confirmation": "Awaiting confirmation",
	confirmed: "Confirmed",
	packed: "Packed & Video Added",
	dispatched: "On the way",
	delivered: "Delivered",
	cancelled: "Cancelled",
	refunded: "Refunded",
	returned: "Returned",
};

/** Short description shown next to a timeline entry. */
const TIMELINE_DESCRIPTION: Record<OrderStatus, string> = {
	"pending-payment": "We received your order and are waiting for payment.",
	"awaiting-confirmation": "We received your cash-on-delivery order and will call or WhatsApp you to confirm it.",
	confirmed: "Payment confirmed — we're packing your order.",
	packed: "Order is packed and dispatch video has been added.",
	dispatched: "Your package is with the courier.",
	delivered: "Your order arrived. Enjoy!",
	cancelled: "This order was cancelled.",
	refunded: "We refunded the order amount.",
	returned: "Order was returned.",
};

/**
 * Convert a Mongoose lean Order to the public storefront shape.
 */
export function toOrder(order: OrderAttributes & { _id: { toString(): string } }): Order {
	const items = asArray<OrderAttributes["items"][number]>(order.items);
	const totals = order.totals ?? {
		subtotalRupees: 0,
		shippingRupees: 0,
		discountRupees: 0,
		paymentSurchargeRupees: 0,
		totalRupees: 0,
	};
	const customer = order.customerSnapshot ?? {
		name: "Customer",
		phoneNumber: "",
		city: "",
	};
	const itemCount = items.reduce((sum, line) => sum + asNumber(line?.quantity), 0);

	const timeline: OrderTimelineEntry[] = asArray<OrderTimelineEntryAttributes>(order.timeline)
		.slice()
		.sort((left: OrderTimelineEntryAttributes, right: OrderTimelineEntryAttributes) => toMillis(left?.occurredAt) - toMillis(right?.occurredAt))
		.map((entry) => ({
			status: entry.status,
			label: resolveOrderStatusLabel(entry.status, order.payment),
			description: resolveTimelineDescription(entry.status, order.payment, entry.note),
			occurredAt: toIsoDate(entry.occurredAt),
		}));

	return {
		id: objectIdString(order._id),
		orderNumber: asString(order.orderNumber),
		placedAt: toIsoDate(order.placedAt),
		status: order.status,
		statusLabel: resolveOrderStatusLabel(order.status, order.payment),
		items: items.map((line) => ({
			id: objectIdString(line?._id) || `${objectIdString(line?.productId)}:${objectIdString(line?.variantId)}`,
			productName: asString(line?.productName),
			variantSummary: asString(line?.variantSummary),
			unitPriceRupees: asNumber(line?.unitPriceRupees),
			quantity: asNumber(line?.quantity),
			imageUrl: line?.imageUrl || undefined,
			productHref: line?.categorySlug && line?.productSlug ? `/${encodeURIComponent(line.categorySlug)}/${encodeURIComponent(line.productSlug)}` : undefined,
			gradeLabel: line?.gradeLabel || undefined,
			warrantyDays: typeof line?.warrantyDays === "number" ? line.warrantyDays : undefined,
			serials: asArray<string>(line?.serials).filter((serial) => typeof serial === "string" && serial.length > 0),
		})),
		delivery: order.delivery,
		payment: order.payment,
		customerName: asString(customer.name, "Customer"),
		customerPhone: asString(customer.phoneNumber),
		city: asString(customer.city),
		address: order.address
			? {
					recipientName: asString(order.address.recipientName),
					phoneNumber: asString(order.address.phoneNumber),
					city: asString(order.address.city),
					area: order.address.area,
					street: order.address.street,
					postalCode: order.address.postalCode,
				}
			: undefined,
		totals: {
			subtotalRupees: asNumber(totals.subtotalRupees),
			shippingRupees: asNumber(totals.shippingRupees),
			discountRupees: asNumber(totals.discountRupees),
			paymentSurchargeRupees: asNumber(totals.paymentSurchargeRupees),
			totalRupees: asNumber(totals.totalRupees),
			itemCount,
		},
		timeline,
		trackingNote: order.trackingNote,
		dispatchVideoUrl: order.dispatchVideoUrl,
		courier: order.courier || undefined,
		trackingNumber: order.trackingNumber || undefined,
		paymentProof: order.paymentProof?.url
			? { url: order.paymentProof.url, reference: order.paymentProof.reference || undefined, uploadedAt: toIsoDate(order.paymentProof.uploadedAt) }
			: undefined,
		estimatedDeliveryAt: order.estimatedDeliveryAt ? toIsoDate(order.estimatedDeliveryAt) : undefined,
		pointsEarned: order.pointsEarned ?? 0,
		pointsRedeemed: order.pointsRedeemed ?? 0,
		codAdvanceRupees: asNumber(order.codAdvanceRupees),
		payments: toMoneyEntries(order.payments),
		refunds: toMoneyEntries(order.refunds),
		money: summarizeOrderMoney({ totalRupees: asNumber(totals.totalRupees), payments: order.payments, refunds: order.refunds }),
		deliveredAt: resolveDeliveredAt(order.timeline),
	};
}

function resolveDeliveredAt(timeline: OrderAttributes["timeline"] | undefined): string | undefined {
	let latest = 0;
	for (const entry of asArray<OrderTimelineEntryAttributes>(timeline)) {
		if (entry?.status === "delivered") {
			latest = Math.max(latest, toMillis(entry.occurredAt));
		}
	}
	return latest > 0 ? new Date(latest).toISOString() : undefined;
}
