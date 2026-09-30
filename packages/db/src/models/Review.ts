import mongoose, { Schema, type Model } from "mongoose";

import { REVIEW_BODY_MAX_LENGTH, REVIEW_RATING_MAX, REVIEW_RATING_MIN, REVIEW_REPLY_MAX_LENGTH, REVIEW_STATUSES, REVIEW_TITLE_MAX_LENGTH, type ReviewStatus } from "@store/shared";

/**
 * A verified-purchase product review. Created by the customer from a
 * delivered order (one per customer + product + order), shown on the PDP
 * only after an admin approves it. Approved reviews feed the denormalized
 * `Product.ratingAverage` / `ratingCount` (see `recomputeProductRating`).
 */
export interface ReviewAttributes {
	productId: mongoose.Types.ObjectId;
	/** Variant bought (display only — ratings aggregate per product). */
	variantId?: mongoose.Types.ObjectId;
	customerId: mongoose.Types.ObjectId;
	orderId: mongoose.Types.ObjectId;
	orderNumber: string;
	rating: number;
	title?: string;
	body: string;
	/** Public attribution snapshot, e.g. `Ayesha K.` (never the full name / phone). */
	reviewerName: string;
	/** Variant summary snapshot, e.g. `Grade A · 128 GB`. */
	variantSummary?: string;
	status: ReviewStatus;
	verifiedPurchase: boolean;
	reply?: { body: string; repliedAt: Date; repliedByUserId?: mongoose.Types.ObjectId };
	moderatedAt?: Date;
	moderatedByUserId?: mongoose.Types.ObjectId;
}

const reviewSchema = new Schema<ReviewAttributes>(
	{
		productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
		variantId: { type: Schema.Types.ObjectId },
		customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
		orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
		orderNumber: { type: String, required: true, trim: true, maxlength: 40 },
		rating: { type: Number, required: true, min: REVIEW_RATING_MIN, max: REVIEW_RATING_MAX },
		title: { type: String, trim: true, maxlength: REVIEW_TITLE_MAX_LENGTH },
		body: { type: String, required: true, trim: true, maxlength: REVIEW_BODY_MAX_LENGTH },
		reviewerName: { type: String, required: true, trim: true, maxlength: 40 },
		variantSummary: { type: String, trim: true, maxlength: 200 },
		status: { type: String, enum: REVIEW_STATUSES, required: true, default: "pending" },
		verifiedPurchase: { type: Boolean, required: true, default: true },
		reply: {
			type: new Schema(
				{
					body: { type: String, required: true, trim: true, maxlength: REVIEW_REPLY_MAX_LENGTH },
					repliedAt: { type: Date, required: true },
					repliedByUserId: { type: Schema.Types.ObjectId, ref: "User" },
				},
				{ _id: false },
			),
			default: undefined,
		},
		moderatedAt: { type: Date },
		moderatedByUserId: { type: Schema.Types.ObjectId, ref: "User" },
	},
	{ timestamps: true },
);

// One review per customer + product + order (also the idempotency guard for double submits).
reviewSchema.index({ customerId: 1, productId: 1, orderId: 1 }, { unique: true, name: "customerId_1_productId_1_orderId_1" });
// PDP: approved reviews for a product, newest first (+ rating aggregate).
reviewSchema.index({ productId: 1, status: 1, createdAt: -1 });
// Admin moderation queue.
reviewSchema.index({ status: 1, createdAt: -1 });

export const Review: Model<ReviewAttributes> = (mongoose.models.Review as Model<ReviewAttributes>) ?? mongoose.model<ReviewAttributes>("Review", reviewSchema);
