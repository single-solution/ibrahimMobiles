/**
 * Back-in-stock / price-drop WhatsApp alerts — pure decision + copy helpers.
 * The `StockAlert` model stores subscriptions; the dispatcher in `@store/db`
 * decides with `shouldSendStockAlert` and messages with `buildStockAlertMessage`.
 */

import { formatCurrencyAmount } from "./storeLocale";

export const STOCK_ALERT_TYPES = ["stock", "price"] as const;
export type StockAlertType = (typeof STOCK_ALERT_TYPES)[number];

export function isStockAlertType(value: unknown): value is StockAlertType {
	return typeof value === "string" && (STOCK_ALERT_TYPES as readonly string[]).includes(value);
}

/** Alerts processed per variant change (bounded fan-out per admin save). */
export const STOCK_ALERT_BATCH_LIMIT = 200;

export interface VariantCommerceState {
	priceRupees: number;
	quantity: number;
	forceOutOfStock: boolean;
}

export function isCommerceStateInStock(state: VariantCommerceState): boolean {
	return !state.forceOutOfStock && state.quantity > 0;
}

export interface StockAlertSubscription {
	type: StockAlertType;
	/** Price-drop only: notify at or below this price (absent = any drop below the price at subscribe time). */
	targetPriceRupees?: number | null;
	/** Price when the customer subscribed. */
	priceAtSubscribeRupees?: number | null;
}

/**
 * Whether a variant change (before → after) should fire this alert.
 *   stock: the variant went from not buyable to buyable.
 *   price: it is buyable and the price is now below the reference price
 *          (target, else the price at subscribe time, else the previous price).
 */
export function shouldSendStockAlert(alert: StockAlertSubscription, before: VariantCommerceState, after: VariantCommerceState): boolean {
	const nowInStock = isCommerceStateInStock(after);
	if (alert.type === "stock") {
		return nowInStock && !isCommerceStateInStock(before);
	}
	if (!nowInStock || !(after.priceRupees > 0)) return false;
	const reference =
		typeof alert.targetPriceRupees === "number" && alert.targetPriceRupees > 0
			? alert.targetPriceRupees
			: typeof alert.priceAtSubscribeRupees === "number" && alert.priceAtSubscribeRupees > 0
				? alert.priceAtSubscribeRupees - 1
				: before.priceRupees - 1;
	const becameBuyableOrCheaper = after.priceRupees < before.priceRupees || !isCommerceStateInStock(before);
	return becameBuyableOrCheaper && after.priceRupees <= reference;
}

export interface StockAlertMessageInput {
	type: StockAlertType;
	siteName: string;
	productName: string;
	priceRupees: number;
	productUrl: string;
	unsubscribeUrl: string;
}

export function buildStockAlertMessage(input: StockAlertMessageInput): string {
	const headline =
		input.type === "stock"
			? `Good news — ${input.productName} is back in stock at ${input.siteName}.`
			: `Price drop at ${input.siteName}: ${input.productName} is now ${formatCurrencyAmount(input.priceRupees)}.`;
	const priceLine = input.type === "stock" ? `Price: ${formatCurrencyAmount(input.priceRupees)}` : "";
	return [headline, priceLine, `Order here: ${input.productUrl}`, "", `You asked us to tell you. Stop these alerts: ${input.unsubscribeUrl}`]
		.filter((line, index, lines) => line !== "" || (index > 0 && lines[index - 1] !== ""))
		.join("\n")
		.trim();
}

/** Storefront path of the (confirm-then-POST) unsubscribe page for an alert token. */
export function stockAlertUnsubscribePath(token: string): string {
	return `/alerts/unsubscribe/${encodeURIComponent(token)}`;
}

const UNSUBSCRIBE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;

export function isStockAlertToken(value: unknown): value is string {
	return typeof value === "string" && UNSUBSCRIBE_TOKEN_PATTERN.test(value);
}
