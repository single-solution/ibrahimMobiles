/**
 * Review aggregates. `Product.ratingAverage` / `ratingCount` are a
 * denormalised summary of APPROVED reviews only, recomputed after every
 * moderation change so listing cards and Product JSON-LD never scan reviews.
 */

import { Types } from "mongoose";

import { summarizeRatings } from "@store/shared";

import { Product } from "./models/Product";
import { Review } from "./models/Review";

export interface ProductRatingSummary {
	ratingAverage: number;
	ratingCount: number;
}

/** Recompute + store the approved-review summary for one product. */
export async function recomputeProductRating(productId: string | Types.ObjectId): Promise<ProductRatingSummary> {
	const id = typeof productId === "string" ? new Types.ObjectId(productId) : productId;
	const rows = await Review.aggregate<{ _id: null; ratings: number[] }>([
		{ $match: { productId: id, status: "approved" } },
		{ $group: { _id: null, ratings: { $push: "$rating" } } },
	]);
	const summary = summarizeRatings(rows[0]?.ratings ?? []);
	const update = summary.count > 0 ? { $set: { ratingAverage: summary.average, ratingCount: summary.count } } : { $unset: { ratingAverage: "", ratingCount: "" } };
	await Product.updateOne({ _id: id }, update);
	return { ratingAverage: summary.average, ratingCount: summary.count };
}
