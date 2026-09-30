/**
 * Back-in-stock / price-drop WhatsApp alerts — dispatch side.
 *
 * Admin variant / stock routes snapshot the product's variants before the
 * write (`snapshotVariantCommerce`) and call `dispatchStockAlertsForProduct`
 * in `after()` with that snapshot. Each pending alert whose condition now
 * holds (`shouldSendStockAlert`) is claimed atomically (pending → notified,
 * so two concurrent saves can't double-send), messaged with
 * `sendCustomerWhatsApp` (a failed gateway send is queued in the outbox),
 * and released back to pending when WhatsApp is off / not configured.
 * Best-effort: never throws.
 */

import { randomBytes } from "node:crypto";

import { Types } from "mongoose";

import { sendCustomerWhatsApp } from "@store/shared/server";
import {
	buildStockAlertMessage,
	logger,
	MS_PER_SECOND,
	productDisplayName,
	resolvePublicSiteUrl,
	SECONDS_PER_DAY,
	shouldSendStockAlert,
	STOCK_ALERT_BATCH_LIMIT,
	STOCK_ALERT_PENDING_MAX_DAYS,
	STOCK_ALERT_RETENTION_DAYS_AFTER_NOTIFY,
	stockAlertUnsubscribePath,
	type VariantCommerceState,
} from "@store/shared";

import { Brand } from "./models/Brand";
import { Product } from "./models/Product";
import { StockAlert } from "./models/StockAlert";
import { getStoreSettings } from "./storeSettings";

const DAY_MS = SECONDS_PER_DAY * MS_PER_SECOND;

export type VariantCommerceSnapshot = Map<string, VariantCommerceState>;

interface VariantLike {
	_id?: unknown;
	priceRupees?: number;
	quantity?: number;
	forceOutOfStock?: boolean;
}

/** Variant id → price / stock state, taken before an admin write. */
export function snapshotVariantCommerce(variants: ReadonlyArray<VariantLike> | null | undefined): VariantCommerceSnapshot {
	const snapshot: VariantCommerceSnapshot = new Map();
	for (const variant of variants ?? []) {
		if (!variant?._id) continue;
		snapshot.set(String(variant._id), {
			priceRupees: Number(variant.priceRupees ?? 0),
			quantity: Number(variant.quantity ?? 0),
			forceOutOfStock: variant.forceOutOfStock === true,
		});
	}
	return snapshot;
}

/** New random unsubscribe token (URL-safe). */
export function createStockAlertToken(): string {
	return randomBytes(18).toString("base64url");
}

export function pendingStockAlertExpiry(now: Date = new Date()): Date {
	return new Date(now.getTime() + STOCK_ALERT_PENDING_MAX_DAYS * DAY_MS);
}

export interface StockAlertDispatchResult {
	sent: number;
	failed: number;
}

interface PendingAlertLean {
	_id: Types.ObjectId;
	variantId: Types.ObjectId;
	phone: string;
	type: "stock" | "price";
	targetPriceRupees?: number;
	priceAtSubscribeRupees?: number;
	token: string;
}

interface ProductLean {
	_id: Types.ObjectId;
	name: string;
	slug: string;
	brandSlug: string;
	categorySlug: string;
	isActive?: boolean;
	isArchived?: boolean;
	variants?: VariantLike[];
}

const PRODUCT_ALERT_PROJECTION = { name: 1, slug: 1, brandSlug: 1, categorySlug: 1, isActive: 1, isArchived: 1, variants: 1 } as const;

async function loadAlertableProduct(productId: string): Promise<ProductLean | null> {
	if (!Types.ObjectId.isValid(productId)) return null;
	const product = await Product.findById(productId).select(PRODUCT_ALERT_PROJECTION).lean<ProductLean>();
	if (!product || product.isActive === false || product.isArchived === true) return null;
	return product;
}

/** Send every pending alert of `productId` that the before → after change satisfies. */
export async function dispatchStockAlertsForProduct(productId: string, before: VariantCommerceSnapshot): Promise<StockAlertDispatchResult> {
	try {
		const product = await loadAlertableProduct(productId);
		return product ? await dispatchForLoadedProduct(product, before) : { sent: 0, failed: 0 };
	} catch (error) {
		logger.error({ error, productId }, "stock alert dispatch failed");
		return { sent: 0, failed: 0 };
	}
}

export interface ReleasedStockLine {
	productId: unknown;
	variantId: unknown;
	quantity: number;
}

/**
 * Back-in-stock alerts for units that went back into the pool without an
 * admin variant write (order cancelled / expired / refunded, return-claim
 * restock, order line removed). The "before" state is the current variant
 * state minus the released quantity, so only a variant that went from sold
 * out to available triggers alerts. Lines are merged per product (one read +
 * one alert query per product, however many orders released it). Call it
 * after the release — from `after()` or at the end of a cron batch, never
 * inside a transaction. Best-effort: never throws.
 */
export async function dispatchStockAlertsForReleasedStock(lines: ReadonlyArray<ReleasedStockLine>): Promise<StockAlertDispatchResult> {
	const total: StockAlertDispatchResult = { sent: 0, failed: 0 };
	const released = new Map<string, Map<string, number>>();
	for (const line of lines) {
		if (!line?.productId || !line.variantId || !(line.quantity > 0)) continue;
		const productId = String(line.productId);
		const variantId = String(line.variantId);
		const perVariant = released.get(productId) ?? new Map<string, number>();
		perVariant.set(variantId, (perVariant.get(variantId) ?? 0) + line.quantity);
		released.set(productId, perVariant);
	}
	for (const [productId, perVariant] of released) {
		try {
			const product = await loadAlertableProduct(productId);
			if (!product) continue;
			const before = snapshotVariantCommerce(product.variants);
			for (const [variantId, quantity] of perVariant) {
				const state = before.get(variantId);
				if (state) before.set(variantId, { ...state, quantity: Math.max(0, state.quantity - quantity) });
			}
			const result = await dispatchForLoadedProduct(product, before);
			total.sent += result.sent;
			total.failed += result.failed;
		} catch (error) {
			logger.error({ error, productId }, "stock alert dispatch after release failed");
		}
	}
	return total;
}

async function dispatchForLoadedProduct(product: ProductLean, before: VariantCommerceSnapshot): Promise<StockAlertDispatchResult> {
	const result: StockAlertDispatchResult = { sent: 0, failed: 0 };
	const productId = String(product._id);
	try {
		const after = snapshotVariantCommerce(product.variants);
		const changedVariantIds = [...after.keys()].filter((id) => {
			const previous = before.get(id);
			const next = after.get(id)!;
			return !previous || previous.priceRupees !== next.priceRupees || previous.quantity !== next.quantity || previous.forceOutOfStock !== next.forceOutOfStock;
		});
		if (changedVariantIds.length === 0) return result;

		const alerts = await StockAlert.find({ productId: product._id, status: "pending", variantId: { $in: changedVariantIds.map((id) => new Types.ObjectId(id)) } })
			.select({ variantId: 1, phone: 1, type: 1, targetPriceRupees: 1, priceAtSubscribeRupees: 1, token: 1 })
			.limit(STOCK_ALERT_BATCH_LIMIT)
			.lean<PendingAlertLean[]>();
		if (alerts.length === 0) return result;

		const [settings, brand] = await Promise.all([getStoreSettings(), Brand.findOne({ slug: product.brandSlug }).select({ name: 1 }).lean<{ name?: string }>()]);
		const siteUrl = resolvePublicSiteUrl(settings.publicSiteUrl).replace(/\/$/, "");
		const productName = productDisplayName(brand?.name ?? "", product.name);
		const productUrl = `${siteUrl}/${product.categorySlug}/${product.slug}`;

		for (const alert of alerts) {
			const variantId = String(alert.variantId);
			const next = after.get(variantId);
			const previous = before.get(variantId) ?? { priceRupees: next?.priceRupees ?? 0, quantity: 0, forceOutOfStock: true };
			if (!next || !shouldSendStockAlert(alert, previous, next)) continue;

			const notifiedAt = new Date();
			const claimed = await StockAlert.findOneAndUpdate(
				{ _id: alert._id, status: "pending" },
				{ $set: { status: "notified", notifiedAt, expiresAt: new Date(notifiedAt.getTime() + STOCK_ALERT_RETENTION_DAYS_AFTER_NOTIFY * DAY_MS) } },
			).lean();
			if (!claimed) continue;

			const text = buildStockAlertMessage({
				type: alert.type,
				siteName: settings.siteName,
				productName,
				priceRupees: next.priceRupees,
				productUrl,
				unsubscribeUrl: `${siteUrl}${stockAlertUnsubscribePath(alert.token)}`,
			});
			// Sent, or queued in the notification outbox for retry → the alert is done.
			// Skipped (WhatsApp off / not configured) or a hard failure → back to pending.
			const sendResult = await sendCustomerWhatsApp({ phone: alert.phone, text, kind: `stock-alert-${alert.type}` });
			const ok = sendResult.ok || sendResult.queued === true;
			if (ok) {
				result.sent += 1;
			} else {
				result.failed += 1;
				// Give it back so the next restock / price change can retry.
				await StockAlert.updateOne({ _id: alert._id, status: "notified" }, { $set: { status: "pending", expiresAt: pendingStockAlertExpiry() }, $unset: { notifiedAt: "" } }).catch(
					() => undefined,
				);
			}
		}
	} catch (error) {
		logger.error({ error, productId }, "stock alert dispatch failed");
	}
	return result;
}
