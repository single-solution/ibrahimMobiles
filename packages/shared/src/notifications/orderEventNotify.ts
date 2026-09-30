import { formatPrice } from "../formatters";
import { getPaymentMethodLabel } from "../constants";
import { orderPaymentToCheckoutId } from "../checkout/paymentInstructions";
import type { OrderPaymentMethod } from "../checkout/paymentInstructions";

import { dispatchStaffEmailAlerts } from "./staffAlertDispatch";

export type OrderNotifyEvent = "placed" | "status_changed" | "payment_confirmed" | "cancelled" | "payment_proof";

const STATUS_LABELS: Record<string, string> = {
	"pending-payment": "Pending payment",
	"awaiting-confirmation": "Awaiting COD confirmation",
	confirmed: "Confirmed",
	packed: "Packed",
	dispatched: "Dispatched",
	delivered: "Delivered",
	cancelled: "Cancelled",
	refunded: "Refunded",
	returned: "Returned",
};

export interface OrderEventNotifyInput {
	event: OrderNotifyEvent;
	orderId: string;
	orderNumber: string;
	customerName: string;
	customerPhone?: string;
	payment: OrderPaymentMethod;
	totalRupees: number;
	previousStatus?: string;
	nextStatus: string;
	siteName: string;
	adminSiteUrl?: string;
	staffEmails: string[];
	/** Extra line for the staff email, e.g. the customer's transfer reference. */
	note?: string;
}

function statusLabel(status: string): string {
	return STATUS_LABELS[status] ?? status;
}

function eventHeadline(input: OrderEventNotifyInput): string {
	switch (input.event) {
		case "placed":
			return `New order ${input.orderNumber}`;
		case "payment_confirmed":
			return `Payment received · ${input.orderNumber}`;
		case "cancelled":
			return `Order cancelled · ${input.orderNumber}`;
		case "payment_proof":
			return `Payment proof uploaded · ${input.orderNumber}`;
		case "status_changed":
			return `Order ${input.orderNumber} → ${statusLabel(input.nextStatus)}`;
		default:
			return `Order ${input.orderNumber}`;
	}
}

function buildStaffBody(input: OrderEventNotifyInput): string {
	const adminBase = input.adminSiteUrl?.trim() || process.env.ADMIN_SITE_URL?.trim() || "";
	const orderPath = adminBase ? `${adminBase.replace(/\/$/, "")}/orders?order=${encodeURIComponent(input.orderNumber)}` : "/orders";
	const paymentLabel = getPaymentMethodLabel(orderPaymentToCheckoutId(input.payment) ?? input.payment);

	return [
		`${eventHeadline(input)} on ${input.siteName}`,
		"",
		`Order: ${input.orderNumber}`,
		input.previousStatus && input.event === "status_changed" ? `Was: ${statusLabel(input.previousStatus)}` : "",
		`Status: ${statusLabel(input.nextStatus)}`,
		`Payment: ${paymentLabel}`,
		`Total: ${formatPrice(input.totalRupees)}`,
		input.note ? input.note : "",
		"",
		`Customer: ${input.customerName || "Customer"}`,
		input.customerPhone ? `Phone: ${input.customerPhone}` : "",
		"",
		`Open in admin: ${orderPath}`,
	]
		.filter(Boolean)
		.join("\n");
}

/** Staff email alerts for order lifecycle events. */
export async function notifyStaffOnOrderEvent(input: OrderEventNotifyInput): Promise<void> {
	await dispatchStaffEmailAlerts({
		recipients: input.staffEmails,
		subject: `${eventHeadline(input)} · ${input.siteName}`,
		body: buildStaffBody(input),
		context: { orderId: input.orderId, event: input.event },
	});
}

/** Staff notifications for a single order event. */
export async function dispatchOrderEventNotifications(input: OrderEventNotifyInput): Promise<void> {
	await notifyStaffOnOrderEvent(input);
}
