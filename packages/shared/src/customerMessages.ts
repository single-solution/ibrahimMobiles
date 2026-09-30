/**
 * Customer-facing WhatsApp message templates (client-safe — the admin
 * Notifications settings preview renders these in the browser).
 *
 * Templates use `{{placeholder}}` tokens. Unknown tokens render as empty
 * strings, then the result is tidied: runs of spaces collapse, blank
 * leading/trailing whitespace is trimmed and 3+ newlines become 2, so an
 * optional value (tracking link, cancel reason) can sit in a template
 * without leaving gaps when it is missing. A line whose placeholders all
 * rendered empty and that then ends in a dangling label (`Track it here:`)
 * is dropped entirely.
 *
 * Brand, links and amounts come from the caller (store settings on the
 * server) — nothing here hardcodes the store name, currency or domain.
 */

import { reviewRequestUrl } from "./reviews";
import { formatCurrencyAmount } from "./storeLocale";
import type { StoreSettings } from "./storeSettings";

/** Order lifecycle messages the store sends to the customer. */
export const CUSTOMER_ORDER_MESSAGE_KINDS = ["placed", "confirmed", "packed", "dispatched", "delivered", "cancelled", "refunded"] as const;

export type CustomerOrderMessageKind = (typeof CUSTOMER_ORDER_MESSAGE_KINDS)[number];

/** Every placeholder a customer order template may use, with a short admin-facing hint. */
export const CUSTOMER_MESSAGE_PLACEHOLDERS = {
	brand: "Store name (Settings → Store identity)",
	customerName: "Customer's first name",
	orderNumber: "Order number",
	total: "Order total with currency",
	payment: "Payment method label",
	deliveryMethod: "Courier delivery or store pickup",
	orderLink: "Link to the order page on the storefront",
	courier: "Courier name (dispatched)",
	trackingNumber: "Courier tracking number (dispatched)",
	trackingLink: "Courier tracking link (dispatched)",
	trackingDetails: "Courier + tracking number + link, one per line (dispatched)",
	reason: "Cancellation reason line (cancelled)",
	reviewUrl: "Link where the customer reviews the delivered items (delivered)",
} as const;

export type CustomerMessagePlaceholder = keyof typeof CUSTOMER_MESSAGE_PLACEHOLDERS;

export type CustomerMessageVariables = Partial<Record<CustomerMessagePlaceholder, string>>;

/** Factory defaults — the admin can override each one under Settings → Notifications. */
export const DEFAULT_CUSTOMER_ORDER_MESSAGES: Readonly<Record<CustomerOrderMessageKind, string>> = {
	placed: "Assalam o Alaikum {{customerName}}! Thank you for ordering from {{brand}}.\nOrder {{orderNumber}} · {{total}} · {{payment}}.\nTrack it here: {{orderLink}}",
	confirmed: "Good news {{customerName}} — your {{brand}} order {{orderNumber}} is confirmed and is being prepared.\n{{orderLink}}",
	packed: "Your {{brand}} order {{orderNumber}} is packed and will be handed to the courier soon.\n{{orderLink}}",
	dispatched: "Your {{brand}} order {{orderNumber}} is on the way!\n{{trackingDetails}}\nOrder details: {{orderLink}}",
	delivered:
		"Your {{brand}} order {{orderNumber}} has been delivered. Thank you for shopping with us, {{customerName}}!\nHow was it? Leave a quick review: {{reviewUrl}}\nNeed help? Just reply to this message.",
	cancelled: "Your {{brand}} order {{orderNumber}} has been cancelled. {{reason}}\nIf this is unexpected, reply to this message and we'll help.",
	refunded: "We've refunded {{total}} for your {{brand}} order {{orderNumber}}. It may take a few working days to reflect in your account.",
};

const PLACEHOLDER_PATTERN = /\{\{\s*([a-zA-Z]+)\s*\}\}/g;
/** WhatsApp caps a text message around 4096 chars — stay well under it. */
export const CUSTOMER_MESSAGE_MAX_CHARS = 1_000;

/** Fill `{{placeholders}}` and tidy the whitespace left by empty values. */
export function renderMessageTemplate(template: string, variables: Readonly<Record<string, string | undefined>>): string {
	return template
		.split("\n")
		.flatMap((line) => {
			let placeholders = 0;
			let filledCount = 0;
			const filled = line
				.replace(PLACEHOLDER_PATTERN, (_match, name: string) => {
					const value = (variables[name] ?? "").trim();
					placeholders += 1;
					if (value) {
						filledCount += 1;
					}
					return value;
				})
				.replace(/[ \t]{2,}/g, " ")
				.trim();
			// `Leave a review: {{reviewUrl}}` with no URL → drop the orphaned label.
			if (placeholders > 0 && filledCount === 0 && filled.endsWith(":")) {
				return [];
			}
			return filled.split("\n").map((part) => part.trim());
		})
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim()
		.slice(0, CUSTOMER_MESSAGE_MAX_CHARS);
}

/** Placeholders used in `template` that the renderer doesn't know (typos in admin edits). */
export function findUnknownPlaceholders(template: string): string[] {
	const unknown = new Set<string>();
	for (const match of template.matchAll(PLACEHOLDER_PATTERN)) {
		const name = match[1] ?? "";
		if (!(name in CUSTOMER_MESSAGE_PLACEHOLDERS)) {
			unknown.add(name);
		}
	}
	return [...unknown];
}

/**
 * Earlier factory defaults. Saving the Settings form stores the default text
 * verbatim, so a stored template equal to one of these is upgraded to the
 * current default (e.g. the delivered message gaining `{{reviewUrl}}`).
 */
const LEGACY_DEFAULT_CUSTOMER_ORDER_MESSAGES: Partial<Record<CustomerOrderMessageKind, readonly string[]>> = {
	delivered: ["Your {{brand}} order {{orderNumber}} has been delivered. Thank you for shopping with us, {{customerName}}!\nNeed help? Just reply to this message."],
};

/** Admin template when non-blank (and not an old factory default), else the current factory default. */
export function resolveCustomerMessageTemplate(kind: CustomerOrderMessageKind, override: string | undefined): string {
	const trimmed = override?.trim();
	if (!trimmed || LEGACY_DEFAULT_CUSTOMER_ORDER_MESSAGES[kind]?.includes(trimmed)) {
		return DEFAULT_CUSTOMER_ORDER_MESSAGES[kind];
	}
	return trimmed;
}

/** `Courier: …` / `Tracking #: …` / `Track: …` lines for the dispatched message. */
export function buildTrackingDetails(input: { courier?: string; trackingNumber?: string; trackingLink?: string }): string {
	return [
		input.courier?.trim() ? `Courier: ${input.courier.trim()}` : "",
		input.trackingNumber?.trim() ? `Tracking #: ${input.trackingNumber.trim()}` : "",
		input.trackingLink?.trim() ? `Track: ${input.trackingLink.trim()}` : "",
	]
		.filter(Boolean)
		.join("\n");
}

/** First name for a friendly greeting (`"Ali Khan"` → `"Ali"`), `""` for placeholders like "Customer". */
export function customerFirstName(name: string | undefined): string {
	const trimmed = name?.trim() ?? "";
	if (!trimmed || trimmed.toLowerCase() === "customer") {
		return "";
	}
	return trimmed.split(/\s+/)[0] ?? "";
}

/** Sample values for the admin template preview. */
export function sampleCustomerMessageVariables(brand: string, siteUrl: string): Required<CustomerMessageVariables> {
	const base = siteUrl.replace(/\/$/, "");
	return {
		brand,
		customerName: "Ali",
		orderNumber: "ORD-2026-00042",
		total: formatCurrencyAmount(84_500),
		payment: "Bank transfer",
		deliveryMethod: "Courier delivery",
		orderLink: `${base}/account/orders/ORD-2026-00042`,
		courier: "TCS",
		trackingNumber: "1234567890",
		trackingLink: "https://courier.example/track/1234567890",
		trackingDetails: buildTrackingDetails({ courier: "TCS", trackingNumber: "1234567890", trackingLink: "https://courier.example/track/1234567890" }),
		reason: "Reason: payment was not received in time.",
		reviewUrl: reviewRequestUrl(base, "ORD-2026-00042"),
	};
}

/** Store-settings field holding each kind's editable template. */
export const CUSTOMER_MESSAGE_SETTING_FIELDS = {
	placed: "customerMsgPlaced",
	confirmed: "customerMsgConfirmed",
	packed: "customerMsgPacked",
	dispatched: "customerMsgDispatched",
	delivered: "customerMsgDelivered",
	cancelled: "customerMsgCancelled",
	refunded: "customerMsgRefunded",
} as const satisfies Record<CustomerOrderMessageKind, keyof StoreSettings>;

/**
 * Render one order message from store settings: the admin's template (or the
 * default) with `{{brand}}` filled from `siteName` unless the caller set it.
 */
export function buildCustomerOrderMessage(
	kind: CustomerOrderMessageKind,
	variables: CustomerMessageVariables,
	settings: Pick<StoreSettings, "siteName" | (typeof CUSTOMER_MESSAGE_SETTING_FIELDS)[CustomerOrderMessageKind]>,
): string {
	const template = resolveCustomerMessageTemplate(kind, settings[CUSTOMER_MESSAGE_SETTING_FIELDS[kind]]);
	return renderMessageTemplate(template, { ...variables, brand: variables.brand ?? settings.siteName.trim() });
}

/**
 * Which customer message (if any) an order event should send. `placed` is
 * the placement event; afterwards the message follows the status the order
 * moved to. `packed` is opt-in; `returned` and unknown statuses send nothing.
 */
export function resolveCustomerOrderMessageKind(input: { event: string; nextStatus: string; previousStatus?: string; packedEnabled: boolean }): CustomerOrderMessageKind | null {
	if (input.event === "placed") {
		return "placed";
	}
	if (input.event !== "status_changed" && input.event !== "cancelled" && input.event !== "payment_confirmed") {
		return null;
	}
	if (input.previousStatus && input.previousStatus === input.nextStatus) {
		return null;
	}
	switch (input.nextStatus) {
		case "confirmed":
		case "dispatched":
		case "delivered":
		case "cancelled":
		case "refunded":
			return input.nextStatus;
		case "packed":
			return input.packedEnabled ? "packed" : null;
		default:
			return null;
	}
}
