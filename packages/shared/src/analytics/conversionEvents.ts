/**
 * Conversion events → per-network payloads (GA4, Meta Pixel, TikTok Pixel).
 * Pure and client-safe; the storefront dispatcher decides which networks are
 * loaded and consented before sending.
 *
 * `content_ids` / `item_id` are **variant ids** (the purchasable SKU — same
 * id the merchant feed and Product JSON-LD `sku` use).
 */

import { STORE_CURRENCY } from "../storeLocale";

export const CONVERSION_EVENT_NAMES = ["view_content", "add_to_cart", "initiate_checkout", "purchase", "search", "contact"] as const;

export type ConversionEventName = (typeof CONVERSION_EVENT_NAMES)[number];

export interface ConversionItem {
	variantId: string;
	productId: string;
	name: string;
	brand?: string;
	category?: string;
	/** Grade / variant summary. */
	variant?: string;
	unitPrice: number;
	quantity: number;
}

export interface ConversionEvent {
	name: ConversionEventName;
	items?: ConversionItem[];
	/** Total value; defaults to Σ unitPrice × quantity. */
	value?: number;
	currency?: string;
	/** Purchase only. */
	orderNumber?: string;
	/** Search only. */
	searchQuery?: string;
	/** Contact only, e.g. `whatsapp`. */
	channel?: string;
}

export interface NetworkPayload {
	event: string;
	params: Record<string, unknown>;
}

export interface ConversionPayloads {
	ga4: NetworkPayload;
	meta: NetworkPayload & { custom: boolean };
	tiktok: NetworkPayload;
}

const MAX_ITEMS = 50;
const MAX_QUERY_CHARS = 100;

function roundMoney(value: number): number {
	return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

export function conversionValue(event: ConversionEvent): number {
	if (typeof event.value === "number" && Number.isFinite(event.value)) {
		return roundMoney(Math.max(0, event.value));
	}
	return roundMoney((event.items ?? []).reduce((sum, item) => sum + Math.max(0, item.unitPrice) * Math.max(0, item.quantity), 0));
}

const GA4_EVENT: Record<ConversionEventName, string> = {
	view_content: "view_item",
	add_to_cart: "add_to_cart",
	initiate_checkout: "begin_checkout",
	purchase: "purchase",
	search: "search",
	contact: "generate_lead",
};

const META_EVENT: Record<ConversionEventName, string> = {
	view_content: "ViewContent",
	add_to_cart: "AddToCart",
	initiate_checkout: "InitiateCheckout",
	purchase: "Purchase",
	search: "Search",
	contact: "Contact",
};

const TIKTOK_EVENT: Record<ConversionEventName, string> = {
	view_content: "ViewContent",
	add_to_cart: "AddToCart",
	initiate_checkout: "InitiateCheckout",
	purchase: "CompletePayment",
	search: "Search",
	contact: "Contact",
};

/** Build the three network payloads for one event. */
export function buildConversionPayloads(event: ConversionEvent): ConversionPayloads {
	const items = (event.items ?? []).slice(0, MAX_ITEMS);
	const currency = (event.currency ?? STORE_CURRENCY).toUpperCase();
	const value = conversionValue({ ...event, items });
	const hasCommerce = items.length > 0;
	const searchQuery = event.searchQuery?.trim().slice(0, MAX_QUERY_CHARS);
	const contentIds = items.map((item) => item.variantId);
	const numItems = items.reduce((sum, item) => sum + Math.max(0, item.quantity), 0);

	const ga4Params: Record<string, unknown> = {};
	if (hasCommerce) {
		ga4Params.currency = currency;
		ga4Params.value = value;
		ga4Params.items = items.map((item) => ({
			item_id: item.variantId,
			item_name: item.name,
			...(item.brand ? { item_brand: item.brand } : {}),
			...(item.category ? { item_category: item.category } : {}),
			...(item.variant ? { item_variant: item.variant } : {}),
			price: roundMoney(item.unitPrice),
			quantity: item.quantity,
		}));
	}
	if (event.name === "purchase" && event.orderNumber) ga4Params.transaction_id = event.orderNumber;
	if (event.name === "search" && searchQuery) ga4Params.search_term = searchQuery;
	if (event.name === "contact" && event.channel) ga4Params.method = event.channel;

	const metaParams: Record<string, unknown> = {};
	if (hasCommerce) {
		metaParams.content_ids = contentIds;
		metaParams.content_type = "product";
		metaParams.contents = items.map((item) => ({ id: item.variantId, quantity: item.quantity, item_price: roundMoney(item.unitPrice) }));
		metaParams.value = value;
		metaParams.currency = currency;
		if (items.length === 1) metaParams.content_name = items[0]!.name;
		if (event.name === "initiate_checkout" || event.name === "purchase") metaParams.num_items = numItems;
	}
	if (event.name === "purchase" && event.orderNumber) metaParams.order_id = event.orderNumber;
	if (event.name === "search" && searchQuery) metaParams.search_string = searchQuery;
	if (event.name === "contact" && event.channel) metaParams.content_category = event.channel;

	const tiktokParams: Record<string, unknown> = {};
	if (hasCommerce) {
		tiktokParams.content_type = "product";
		tiktokParams.contents = items.map((item) => ({ content_id: item.variantId, content_name: item.name, quantity: item.quantity, price: roundMoney(item.unitPrice) }));
		tiktokParams.value = value;
		tiktokParams.currency = currency;
	}
	if (event.name === "search" && searchQuery) tiktokParams.query = searchQuery;
	if (event.name === "purchase" && event.orderNumber) tiktokParams.order_id = event.orderNumber;

	return {
		ga4: { event: GA4_EVENT[event.name], params: ga4Params },
		meta: { event: META_EVENT[event.name], params: metaParams, custom: false },
		tiktok: { event: TIKTOK_EVENT[event.name], params: tiktokParams },
	};
}

/**
 * Bounded first-party telemetry payload (`AnalyticsEvent` `custom` type):
 * name + ≤ 5 small scalar fields — never names, phones or free text beyond
 * the search query cap.
 */
export function buildFirstPartyConversion(event: ConversionEvent): { eventName: string; eventData: Record<string, string | number> } {
	const items = event.items ?? [];
	const data: Record<string, string | number> = {};
	if (items.length > 0) {
		data.value = conversionValue(event);
		data.items = items.reduce((sum, item) => sum + Math.max(0, item.quantity), 0);
	}
	if (items.length === 1) {
		data.productId = items[0]!.productId.slice(0, 32);
		data.variantId = items[0]!.variantId.slice(0, 32);
	}
	if (event.name === "purchase" && event.orderNumber) data.orderNumber = event.orderNumber.slice(0, 32);
	if (event.name === "contact" && event.channel) data.channel = event.channel.slice(0, 24);
	return { eventName: `conversion:${event.name}`, eventData: data };
}

const PURCHASE_GUARD_PREFIX = "conv:purchase:";

/** sessionStorage key marking an order's Purchase event as sent. */
export function purchaseGuardKey(orderNumber: string): string {
	return `${PURCHASE_GUARD_PREFIX}${orderNumber}`;
}

/** sessionStorage key holding the cart lines of a just-placed order (read by the success page). */
export function pendingPurchaseKey(orderNumber: string): string {
	return `conv:pending:${orderNumber}`;
}
