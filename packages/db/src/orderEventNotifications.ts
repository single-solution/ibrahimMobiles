import { dispatchOrderEventNotifications, sendCustomerWhatsApp, type OrderNotifyEvent } from "@store/shared/server";
import {
	buildCustomerOrderMessage,
	buildTrackingDetails,
	customerFirstName,
	formatPrice,
	getPaymentMethodLabel,
	isLocalPublicSiteUrlFallback,
	logger,
	orderPaymentToCheckoutId,
	parseCourierList,
	resolveCustomerOrderMessageKind,
	resolveOrderTracking,
	resolvePublicSiteUrl,
	reviewRequestUrl,
	type OrderPaymentMethod,
	type StoreSettings,
} from "@store/shared";

import { getIntegrationSettings } from "./integrationSettings";
import type { OrderDoc } from "./models/Order";
import { getStoreSettings } from "./storeSettings";
import { collectStaffEmailRecipients } from "./staffNotifyContacts";

type NotifiableOrder = Pick<OrderDoc, "_id" | "orderNumber" | "payment" | "totals" | "customerSnapshot" | "status"> &
	Partial<Pick<OrderDoc, "delivery" | "courier" | "trackingNumber" | "timeline">>;

interface FireOrderEventOptions {
	event: OrderNotifyEvent;
	order: NotifiableOrder;
	previousStatus?: string;
	nextStatus?: string;
	/** Customer-facing cancellation reason; defaults to the latest cancelled timeline note. */
	reason?: string;
	/** Extra line for the staff email (e.g. a payment reference). */
	staffNote?: string;
}

/**
 * Order lifecycle notifications — staff email + customer WhatsApp. Called by
 * every transition path (storefront placement, admin status change, customer
 * cancel, reservation-expiry cron), always best-effort from `after()` / cron:
 * each channel is isolated and failures are logged, never thrown.
 */
export async function fireOrderEventNotifications(options: FireOrderEventOptions): Promise<void> {
	const { order, event, previousStatus } = options;
	const nextStatus = options.nextStatus ?? order.status ?? "pending-payment";

	const [integration, settings] = await Promise.all([getIntegrationSettings(), getStoreSettings()]);

	const results = await Promise.allSettled([notifyStaff(options, nextStatus, integration, settings), notifyCustomer(options, nextStatus, settings)]);
	for (const result of results) {
		if (result.status === "rejected") {
			logger.warn({ error: result.reason, orderNumber: order.orderNumber, event, previousStatus, nextStatus }, "Order notification channel failed");
		}
	}
}

async function notifyStaff(options: FireOrderEventOptions, nextStatus: string, integration: Awaited<ReturnType<typeof getIntegrationSettings>>, settings: StoreSettings) {
	const { order, event, previousStatus } = options;
	const staffEmails = await collectStaffEmailRecipients(integration, settings);
	if (!staffEmails.length) {
		return;
	}
	await dispatchOrderEventNotifications({
		event,
		orderId: order._id.toString(),
		orderNumber: order.orderNumber,
		customerName: order.customerSnapshot?.name ?? "Customer",
		customerPhone: order.customerSnapshot?.phoneNumber,
		payment: order.payment as OrderPaymentMethod,
		totalRupees: order.totals?.totalRupees ?? 0,
		previousStatus,
		nextStatus,
		siteName: settings.siteName,
		adminSiteUrl: integration.adminSiteUrl.trim() || undefined,
		staffEmails,
		note: options.staffNote,
	});
}

function latestTimelineNote(order: NotifiableOrder, status: string): string | undefined {
	const entries = order.timeline ?? [];
	for (let index = entries.length - 1; index >= 0; index -= 1) {
		const entry = entries[index];
		if (entry?.status === status) {
			return entry.note?.trim() || undefined;
		}
	}
	return undefined;
}

/** Storefront origin for customer links; `""` in production when only the localhost fallback is known. */
function customerLinkBase(settings: StoreSettings): string {
	const base = resolvePublicSiteUrl(settings.publicSiteUrl);
	if (isLocalPublicSiteUrlFallback(base) && process.env.NODE_ENV === "production") {
		return "";
	}
	return base.replace(/\/$/, "");
}

function orderPageLink(settings: StoreSettings, orderNumber: string): string {
	const base = customerLinkBase(settings);
	return base ? `${base}/account/orders/${encodeURIComponent(orderNumber)}` : "";
}

async function notifyCustomer(options: FireOrderEventOptions, nextStatus: string, settings: StoreSettings) {
	const { order, event, previousStatus } = options;
	const kind = resolveCustomerOrderMessageKind({ event, nextStatus, previousStatus, packedEnabled: settings.customerMsgPackedEnabled });
	const phone = order.customerSnapshot?.phoneNumber;
	if (!kind || !phone || !settings.customerWhatsAppNotificationsEnabled) {
		return;
	}

	const tracking = resolveOrderTracking(parseCourierList(settings.couriersJson), order.courier, order.trackingNumber);
	const reasonText = kind === "cancelled" ? (options.reason?.trim() ?? latestTimelineNote(order, "cancelled")) : undefined;
	const text = buildCustomerOrderMessage(
		kind,
		{
			customerName: customerFirstName(order.customerSnapshot?.name),
			orderNumber: order.orderNumber,
			total: formatPrice(order.totals?.totalRupees ?? 0),
			payment: getPaymentMethodLabel(orderPaymentToCheckoutId(order.payment as OrderPaymentMethod) ?? order.payment),
			deliveryMethod: order.delivery === "pickup" ? "Store pickup" : "Courier delivery",
			orderLink: orderPageLink(settings, order.orderNumber),
			courier: tracking.courierName,
			trackingNumber: tracking.trackingNumber,
			trackingLink: tracking.trackingUrl,
			trackingDetails: buildTrackingDetails({ courier: tracking.courierName, trackingNumber: tracking.trackingNumber, trackingLink: tracking.trackingUrl }),
			reason: reasonText ? `Reason: ${reasonText.replace(/\.$/, "")}.` : "",
			reviewUrl: kind === "delivered" && customerLinkBase(settings) ? reviewRequestUrl(customerLinkBase(settings), order.orderNumber) : "",
		},
		settings,
	);

	const result = await sendCustomerWhatsApp({ phone, text, kind: `order-${kind}` });
	if (!result.ok && !result.skipped) {
		logger.warn({ orderNumber: order.orderNumber, kind, error: result.error, queued: result.queued }, "Customer order WhatsApp not delivered");
	}
}
