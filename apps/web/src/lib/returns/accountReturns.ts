/**
 * Storefront side of return / warranty claims: which lines of a delivered
 * order are still claimable (and by which claim type), and the customer-safe
 * view of the claims already raised. Server-only (reads Mongo).
 *
 * Windows come from `@store/shared` `resolveReturnWindow`:
 *   - return / exchange → `moneybackDays` store setting;
 *   - warranty          → the line's `warrantyDays` snapshot taken at
 *                          placement, else the live variant's `warrantyDays`.
 */

import { Types } from "mongoose";

import { connectDB, getStoreSettings, Order, Product, ReturnRequest, type OrderAttributes, type ReturnRequestAttributes } from "@store/db";
import {
	asArray,
	asNumber,
	formatReturnRequestReference,
	objectIdString,
	remainingClaimableQuantity,
	resolveReturnWindow,
	RETURN_REQUEST_TYPES,
	toIsoDate,
	toMillis,
	type ReturnRequestReason,
	type ReturnRequestStatus,
	type ReturnRequestType,
} from "@store/shared";

export interface ClaimWindowView {
	eligible: boolean;
	closesAt?: string;
	reason?: string;
}

export interface ClaimableItemView {
	orderItemId: string;
	productName: string;
	variantSummary: string;
	orderedQuantity: number;
	claimableQuantity: number;
	windows: Record<ReturnRequestType, ClaimWindowView>;
}

export interface CustomerReturnRequestView {
	id: string;
	reference: string;
	type: ReturnRequestType;
	reason: ReturnRequestReason;
	details?: string;
	status: ReturnRequestStatus;
	items: Array<{ orderItemId: string; productName: string; variantSummary: string; quantity: number }>;
	photos: string[];
	createdAt: string;
	updatedAt: string;
	history: Array<{ status: ReturnRequestStatus; occurredAt: string }>;
}

export interface OrderReturnsView {
	items: ClaimableItemView[];
	requests: CustomerReturnRequestView[];
	/** At least one line can still be claimed with at least one type. */
	canRequest: boolean;
}

type OrderLean = Pick<OrderAttributes, "status" | "items" | "timeline" | "orderNumber" | "customerId" | "customerSnapshot"> & { _id: Types.ObjectId };
type ReturnRequestLean = ReturnRequestAttributes & { _id: Types.ObjectId; createdAt?: Date; updatedAt?: Date };

/** Latest `delivered` timeline entry — the start of every claim window. */
export function deliveredAtOf(order: Pick<OrderAttributes, "timeline">): Date | null {
	let latest = 0;
	for (const entry of asArray<OrderAttributes["timeline"][number]>(order.timeline)) {
		if (entry?.status === "delivered") {
			latest = Math.max(latest, toMillis(entry.occurredAt));
		}
	}
	return latest > 0 ? new Date(latest) : null;
}

/** Live variant warranty for lines whose placement snapshot has none (orders placed before snapshots existed). */
async function loadVariantWarrantyDays(items: OrderLean["items"]): Promise<Map<string, number>> {
	const missing = items.filter((line) => typeof line.warrantyDays !== "number");
	const result = new Map<string, number>();
	if (missing.length === 0) {
		return result;
	}
	const productIds = [...new Set(missing.map((line) => String(line.productId)))];
	const products = await Product.find({ _id: { $in: productIds } })
		.select({ "variants._id": 1, "variants.warrantyDays": 1 })
		.lean<Array<{ _id: Types.ObjectId; variants?: Array<{ _id: Types.ObjectId; warrantyDays?: number }> }>>();
	for (const product of products) {
		for (const variant of product.variants ?? []) {
			result.set(String(variant._id), asNumber(variant.warrantyDays));
		}
	}
	return result;
}

function toRequestView(request: ReturnRequestLean): CustomerReturnRequestView {
	const id = objectIdString(request._id);
	return {
		id,
		reference: formatReturnRequestReference(id),
		type: request.type,
		reason: request.reason,
		details: request.details,
		status: request.status,
		items: asArray<ReturnRequestLean["items"][number]>(request.items).map((item) => ({
			orderItemId: objectIdString(item.orderItemId),
			productName: item.productName,
			variantSummary: item.variantSummary ?? "",
			quantity: asNumber(item.quantity),
		})),
		photos: asArray<string>(request.photos),
		createdAt: toIsoDate(request.createdAt),
		updatedAt: toIsoDate(request.updatedAt),
		history: asArray<ReturnRequestLean["history"][number]>(request.history).map((entry) => ({ status: entry.to, occurredAt: toIsoDate(entry.occurredAt) })),
	};
}

/** Compute claimability for an already-loaded order + its existing claims. */
export async function buildOrderReturnsView(order: OrderLean, requests: ReturnRequestLean[], now = new Date()): Promise<OrderReturnsView> {
	const settings = await getStoreSettings();
	const deliveredAt = order.status === "delivered" ? deliveredAtOf(order) : null;
	const variantWarranty = await loadVariantWarrantyDays(order.items ?? []);

	const claimedByItem = new Map<string, number[]>();
	for (const request of requests) {
		if (request.status === "rejected") {
			continue;
		}
		for (const item of request.items ?? []) {
			const key = String(item.orderItemId);
			claimedByItem.set(key, [...(claimedByItem.get(key) ?? []), item.quantity]);
		}
	}

	const items: ClaimableItemView[] = (order.items ?? []).map((line) => {
		const orderItemId = objectIdString(line._id);
		const warrantyDays = typeof line.warrantyDays === "number" ? line.warrantyDays : (variantWarranty.get(String(line.variantId)) ?? 0);
		const windows = Object.fromEntries(
			RETURN_REQUEST_TYPES.map((type) => {
				const window = resolveReturnWindow({ type, deliveredAt, now, moneybackDays: settings.moneybackDays, warrantyDays });
				return [type, window.eligible ? { eligible: true, closesAt: window.closesAt.toISOString() } : { eligible: false, reason: window.reason }];
			}),
		) as Record<ReturnRequestType, ClaimWindowView>;
		return {
			orderItemId,
			productName: line.productName,
			variantSummary: line.variantSummary,
			orderedQuantity: line.quantity,
			claimableQuantity: remainingClaimableQuantity(line.quantity, claimedByItem.get(orderItemId) ?? []),
			windows,
		};
	});

	const canRequest = items.some((item) => item.claimableQuantity > 0 && RETURN_REQUEST_TYPES.some((type) => item.windows[type].eligible));
	return { items, requests: requests.map(toRequestView), canRequest };
}

export async function loadOrderForClaims(customerId: string, orderNumber: string): Promise<OrderLean | null> {
	if (!Types.ObjectId.isValid(customerId)) {
		return null;
	}
	await connectDB();
	return Order.findOne({ customerId: new Types.ObjectId(customerId), orderNumber })
		.select({ status: 1, items: 1, timeline: 1, orderNumber: 1, customerId: 1, customerSnapshot: 1 })
		.lean<OrderLean>();
}

export async function loadReturnRequestsForOrder(orderId: Types.ObjectId): Promise<ReturnRequestLean[]> {
	return ReturnRequest.find({ orderId }).sort({ createdAt: -1 }).limit(50).lean<ReturnRequestLean[]>();
}

/** Everything the order page needs for the returns section (null when the order isn't this customer's). */
export async function getOrderReturnsView(customerId: string, orderNumber: string): Promise<OrderReturnsView | null> {
	const order = await loadOrderForClaims(customerId, orderNumber);
	if (!order) {
		return null;
	}
	const requests = await loadReturnRequestsForOrder(order._id);
	if (order.status !== "delivered" && requests.length === 0) {
		return { items: [], requests: [], canRequest: false };
	}
	return buildOrderReturnsView(order, requests);
}
