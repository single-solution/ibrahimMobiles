/**
 * Admin review moderation queries — list by status (newest first, cursor
 * paginated) with the product name joined in.
 */

import { Types } from "mongoose";

import { connectDB, Product, Review } from "@store/db";
import { isReviewStatus, type ReviewStatus } from "@store/shared";

export interface AdminReview {
	id: string;
	productId: string;
	productName: string;
	productSlug?: string;
	categorySlug?: string;
	customerId: string;
	orderNumber: string;
	rating: number;
	title?: string;
	body: string;
	reviewerName: string;
	variantSummary?: string;
	status: ReviewStatus;
	reply?: { body: string; repliedAt: string };
	createdAt: string;
	moderatedAt?: string;
}

export interface AdminReviewPage {
	reviews: AdminReview[];
	nextCursor: string | null;
	counts: Record<ReviewStatus, number>;
}

const PAGE_SIZE = 30;

interface ReviewLean {
	_id: Types.ObjectId;
	productId: Types.ObjectId;
	customerId: Types.ObjectId;
	orderNumber: string;
	rating: number;
	title?: string;
	body: string;
	reviewerName: string;
	variantSummary?: string;
	status: ReviewStatus;
	reply?: { body: string; repliedAt: Date };
	createdAt: Date;
	moderatedAt?: Date;
}

export function toAdminReview(row: ReviewLean, product?: { name: string; slug: string; categorySlug: string }): AdminReview {
	return {
		id: String(row._id),
		productId: String(row.productId),
		productName: product?.name ?? "Deleted product",
		productSlug: product?.slug,
		categorySlug: product?.categorySlug,
		customerId: String(row.customerId),
		orderNumber: row.orderNumber,
		rating: row.rating,
		title: row.title || undefined,
		body: row.body,
		reviewerName: row.reviewerName,
		variantSummary: row.variantSummary || undefined,
		status: row.status,
		reply: row.reply?.body ? { body: row.reply.body, repliedAt: new Date(row.reply.repliedAt).toISOString() } : undefined,
		createdAt: new Date(row.createdAt).toISOString(),
		moderatedAt: row.moderatedAt ? new Date(row.moderatedAt).toISOString() : undefined,
	};
}

export async function loadAdminReviews(options: { status?: string | null; cursor?: string | null }): Promise<AdminReviewPage> {
	await connectDB();
	const status: ReviewStatus = isReviewStatus(options.status) ? options.status : "pending";
	const filter: Record<string, unknown> = { status };
	const cursorDate = options.cursor ? new Date(options.cursor) : null;
	if (cursorDate && !Number.isNaN(cursorDate.getTime())) {
		filter.createdAt = { $lt: cursorDate };
	}
	const [rows, countRows] = await Promise.all([
		Review.find(filter)
			.sort({ createdAt: -1 })
			.limit(PAGE_SIZE + 1)
			.lean<ReviewLean[]>(),
		Review.aggregate<{ _id: ReviewStatus; count: number }>([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
	]);
	const page = rows.slice(0, PAGE_SIZE);
	const productIds = [...new Set(page.map((row) => String(row.productId)))];
	const products = await Product.find({ _id: { $in: productIds } })
		.select({ name: 1, slug: 1, categorySlug: 1 })
		.lean<Array<{ _id: Types.ObjectId; name: string; slug: string; categorySlug: string }>>();
	const productById = new Map(products.map((product) => [String(product._id), product]));
	const counts: Record<ReviewStatus, number> = { pending: 0, approved: 0, rejected: 0 };
	for (const row of countRows) counts[row._id] = row.count;
	return {
		reviews: page.map((row) => toAdminReview(row, productById.get(String(row.productId)))),
		nextCursor: rows.length > PAGE_SIZE ? new Date(page[page.length - 1]!.createdAt).toISOString() : null,
		counts,
	};
}
