/**
 * Approved product reviews for the PDP + `/api/products/[id]/reviews`.
 * Cross-request cached under the `catalog` tag — admin moderation busts it.
 */

import { unstable_cache } from "next/cache";
import { Types } from "mongoose";

import { connectDB, Review } from "@store/db";
import { REVIEWS_PAGE_SIZE } from "@store/shared";

import { CACHE_TAGS, STOREFRONT_CACHE_TAG, STOREFRONT_CACHE_TTL_SECONDS } from "@/lib/core/cached";

export interface PublicReview {
	id: string;
	rating: number;
	title?: string;
	body: string;
	reviewerName: string;
	variantSummary?: string;
	createdAt: string;
	reply?: { body: string; repliedAt: string };
}

export interface PublicReviewPage {
	reviews: PublicReview[];
	page: number;
	pageCount: number;
	total: number;
}

/** Hard cap on pages served (keeps cache keys and skips bounded). */
export const MAX_REVIEW_PAGES = 50;

interface ReviewLean {
	_id: Types.ObjectId;
	rating: number;
	title?: string;
	body: string;
	reviewerName: string;
	variantSummary?: string;
	createdAt: Date;
	reply?: { body: string; repliedAt: Date };
}

const loadApprovedReviewPage = unstable_cache(
	async (productId: string, page: number): Promise<PublicReviewPage> => {
		if (!Types.ObjectId.isValid(productId)) {
			return { reviews: [], page: 1, pageCount: 0, total: 0 };
		}
		await connectDB();
		const filter = { productId: new Types.ObjectId(productId), status: "approved" as const };
		const safePage = Math.min(Math.max(1, Math.floor(page)), MAX_REVIEW_PAGES);
		const [total, rows] = await Promise.all([
			Review.countDocuments(filter),
			Review.find(filter)
				.sort({ createdAt: -1 })
				.skip((safePage - 1) * REVIEWS_PAGE_SIZE)
				.limit(REVIEWS_PAGE_SIZE)
				.select({ rating: 1, title: 1, body: 1, reviewerName: 1, variantSummary: 1, createdAt: 1, reply: 1 })
				.lean<ReviewLean[]>(),
		]);
		return {
			total,
			page: safePage,
			pageCount: Math.min(MAX_REVIEW_PAGES, Math.ceil(total / REVIEWS_PAGE_SIZE)),
			reviews: rows.map((row) => ({
				id: String(row._id),
				rating: row.rating,
				title: row.title || undefined,
				body: row.body,
				reviewerName: row.reviewerName,
				variantSummary: row.variantSummary || undefined,
				createdAt: new Date(row.createdAt).toISOString(),
				reply: row.reply?.body ? { body: row.reply.body, repliedAt: new Date(row.reply.repliedAt).toISOString() } : undefined,
			})),
		};
	},
	["storefront-approved-reviews-v1"],
	{ revalidate: STOREFRONT_CACHE_TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG, CACHE_TAGS.catalog] },
);

export async function getApprovedReviewPage(productId: string, page = 1): Promise<PublicReviewPage> {
	try {
		return await loadApprovedReviewPage(productId, page);
	} catch {
		return { reviews: [], page: 1, pageCount: 0, total: 0 };
	}
}
