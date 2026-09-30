/**
 * "Download my data" (A24) — everything the store holds about the signed-in
 * customer, as one JSON document. `buildCustomerDataExport` is pure (unit
 * tested); `loadCustomerDataExport` gathers the rows, always scoped by the
 * verified `customerId`. Chat message bodies are not included — only thread
 * metadata — per the export scope; staff-only fields (internal notes,
 * seen-by lists, admin ids) are never exported.
 */

import { Types } from "mongoose";

import { connectDB, Customer, Inquiry, LoyaltyAccount, Order, Review, StockAlert } from "@store/db";

export const DATA_EXPORT_VERSION = 1;

type Id = { toString(): string };

export interface RawCustomerData {
	customer: {
		_id: Id;
		name: string;
		phoneNumber: string;
		city: string;
		isLoyaltyMember?: boolean;
		createdAt?: Date;
		addresses?: Array<{ label?: string; recipientName: string; phoneNumber: string; city: string; area?: string; street?: string; postalCode?: string; isDefault?: boolean }>;
		wishlist?: Array<{ productId: Id; addedAt: Date }>;
		notes?: string;
		seenByAdminIds?: unknown[];
	};
	orders: Array<{
		orderNumber: string;
		status: string;
		placedAt?: Date;
		delivery: string;
		payment: string;
		items: Array<{ productName: string; variantSummary: string; unitPriceRupees: number; quantity: number }>;
		totals: { subtotalRupees: number; shippingRupees: number; discountRupees: number; paymentSurchargeRupees: number; totalRupees: number };
		address?: { recipientName: string; phoneNumber: string; city: string; area?: string; street?: string; postalCode?: string };
		pointsEarned?: number;
		pointsRedeemed?: number;
	}>;
	loyalty: {
		balance: number;
		lifetimeEarned: number;
		pendingFromShipping: number;
		transactions?: Array<{ kind: string; amount: number; occurredAt: Date; reason: string; orderRef?: string }>;
	} | null;
	inquiries: Array<{ _id: Id; status: string; subjectProductName?: string; lastMessageAt?: Date; createdAt?: Date; messageCount?: number }>;
	reviews: Array<{ productId: Id; orderNumber: string; rating: number; title?: string; body: string; status: string; createdAt?: Date }>;
	stockAlerts: Array<{ productId: Id; variantId: Id; type: string; status: string; targetPriceRupees?: number; createdAt?: Date; notifiedAt?: Date }>;
}

function iso(value: Date | undefined | null): string | null {
	return value ? new Date(value).toISOString() : null;
}

export function buildCustomerDataExport(raw: RawCustomerData, now: Date = new Date()) {
	const { customer } = raw;
	return {
		exportVersion: DATA_EXPORT_VERSION,
		generatedAt: now.toISOString(),
		profile: {
			id: customer._id.toString(),
			name: customer.name,
			phoneNumber: customer.phoneNumber,
			city: customer.city,
			isLoyaltyMember: customer.isLoyaltyMember === true,
			joinedAt: iso(customer.createdAt),
		},
		addresses: (customer.addresses ?? []).map((address) => ({
			label: address.label ?? null,
			recipientName: address.recipientName,
			phoneNumber: address.phoneNumber,
			city: address.city,
			area: address.area ?? null,
			street: address.street ?? null,
			postalCode: address.postalCode ?? null,
			isDefault: address.isDefault === true,
		})),
		wishlist: (customer.wishlist ?? []).map((entry) => ({ productId: entry.productId.toString(), addedAt: iso(entry.addedAt) })),
		orders: raw.orders.map((order) => ({
			orderNumber: order.orderNumber,
			status: order.status,
			placedAt: iso(order.placedAt),
			delivery: order.delivery,
			payment: order.payment,
			items: order.items.map((item) => ({ product: item.productName, variant: item.variantSummary, unitPrice: item.unitPriceRupees, quantity: item.quantity })),
			totals: order.totals,
			deliveryAddress: order.address ?? null,
			pointsEarned: order.pointsEarned ?? 0,
			pointsRedeemed: order.pointsRedeemed ?? 0,
		})),
		loyalty: raw.loyalty
			? {
					balance: raw.loyalty.balance,
					lifetimeEarned: raw.loyalty.lifetimeEarned,
					pendingFromShipping: raw.loyalty.pendingFromShipping,
					transactions: (raw.loyalty.transactions ?? []).map((row) => ({
						kind: row.kind,
						amount: row.amount,
						occurredAt: iso(row.occurredAt),
						reason: row.reason,
						orderRef: row.orderRef ?? null,
					})),
				}
			: null,
		chatThreads: raw.inquiries.map((thread) => ({
			id: thread._id.toString(),
			status: thread.status,
			aboutProduct: thread.subjectProductName ?? null,
			startedAt: iso(thread.createdAt),
			lastMessageAt: iso(thread.lastMessageAt),
			messageCount: thread.messageCount ?? null,
		})),
		reviews: raw.reviews.map((review) => ({
			productId: review.productId.toString(),
			orderNumber: review.orderNumber,
			rating: review.rating,
			title: review.title ?? null,
			body: review.body,
			status: review.status,
			submittedAt: iso(review.createdAt),
		})),
		stockAlerts: raw.stockAlerts.map((alert) => ({
			productId: alert.productId.toString(),
			variantId: alert.variantId.toString(),
			type: alert.type,
			status: alert.status,
			targetPrice: alert.targetPriceRupees ?? null,
			createdAt: iso(alert.createdAt),
			notifiedAt: iso(alert.notifiedAt),
		})),
	};
}

export async function loadCustomerDataExport(customerId: string) {
	if (!Types.ObjectId.isValid(customerId)) return null;
	await connectDB();
	const id = new Types.ObjectId(customerId);
	const customer = await Customer.findById(id).lean<RawCustomerData["customer"]>();
	if (!customer) return null;
	const [orders, loyalty, inquiries, reviews, stockAlerts] = await Promise.all([
		Order.find({ customerId: id })
			.sort({ placedAt: -1 })
			.select({ orderNumber: 1, status: 1, placedAt: 1, delivery: 1, payment: 1, items: 1, totals: 1, address: 1, pointsEarned: 1, pointsRedeemed: 1 })
			.lean<RawCustomerData["orders"]>(),
		LoyaltyAccount.findOne({ customerId: id }).select({ balance: 1, lifetimeEarned: 1, pendingFromShipping: 1, transactions: 1 }).lean<RawCustomerData["loyalty"]>(),
		Inquiry.find({ $or: [{ customerId: id }, { phoneNumber: customer.phoneNumber }] })
			.select({ status: 1, subjectProductName: 1, lastMessageAt: 1, createdAt: 1, messageCount: 1 })
			.lean<RawCustomerData["inquiries"]>(),
		Review.find({ customerId: id }).select({ productId: 1, orderNumber: 1, rating: 1, title: 1, body: 1, status: 1, createdAt: 1 }).lean<RawCustomerData["reviews"]>(),
		StockAlert.find({ $or: [{ customerId: id }, { phone: customer.phoneNumber }] })
			.select({ productId: 1, variantId: 1, type: 1, status: 1, targetPriceRupees: 1, createdAt: 1, notifiedAt: 1 })
			.lean<RawCustomerData["stockAlerts"]>(),
	]);
	return buildCustomerDataExport({ customer, orders, loyalty: loyalty ?? null, inquiries, reviews, stockAlerts });
}
