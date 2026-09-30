/**
 * Review state for one of the signed-in customer's orders: which items can
 * still be reviewed (delivered orders only) and what was already submitted.
 * Always scoped by `customerId` from the verified session.
 */

import { Types } from "mongoose";

import { connectDB, Order, Review } from "@store/db";
import { REVIEWABLE_ORDER_STATUS, type ReviewStatus } from "@store/shared";

export interface OrderReviewItem {
	productId: string;
	variantId: string;
	productName: string;
	variantSummary: string;
	review?: { rating: number; status: ReviewStatus };
}

export interface OrderReviewState {
	orderId: string;
	orderNumber: string;
	isReviewable: boolean;
	items: OrderReviewItem[];
}

interface OrderLean {
	_id: Types.ObjectId;
	orderNumber: string;
	status: string;
	items: Array<{ productId: Types.ObjectId; variantId: Types.ObjectId; productName: string; variantSummary: string }>;
}

export async function loadOrderForReview(customerId: string, orderNumber: string): Promise<OrderLean | null> {
	if (!Types.ObjectId.isValid(customerId) || !orderNumber) return null;
	await connectDB();
	return Order.findOne({ customerId: new Types.ObjectId(customerId), orderNumber })
		.select({ orderNumber: 1, status: 1, "items.productId": 1, "items.variantId": 1, "items.productName": 1, "items.variantSummary": 1 })
		.lean<OrderLean>();
}

export async function getOrderReviewState(customerId: string, orderNumber: string): Promise<OrderReviewState | null> {
	const order = await loadOrderForReview(customerId, orderNumber);
	if (!order) return null;
	const reviews = await Review.find({ customerId: new Types.ObjectId(customerId), orderId: order._id })
		.select({ productId: 1, rating: 1, status: 1 })
		.lean<Array<{ productId: Types.ObjectId; rating: number; status: ReviewStatus }>>();
	const byProduct = new Map(reviews.map((review) => [String(review.productId), review]));
	const seen = new Set<string>();
	const items: OrderReviewItem[] = [];
	for (const item of order.items ?? []) {
		const productId = String(item.productId);
		if (seen.has(productId)) continue;
		seen.add(productId);
		const existing = byProduct.get(productId);
		items.push({
			productId,
			variantId: String(item.variantId),
			productName: item.productName,
			variantSummary: item.variantSummary,
			review: existing ? { rating: existing.rating, status: existing.status } : undefined,
		});
	}
	return { orderId: String(order._id), orderNumber: order.orderNumber, isReviewable: order.status === REVIEWABLE_ORDER_STATUS, items };
}
