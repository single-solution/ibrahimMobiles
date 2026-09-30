import type { ClientSession, Types } from "mongoose";

import { logger } from "@store/shared";

import { connectDB } from "./connection";
import { Offer, Order } from "./models";

function usageLimitFilter() {
	return {
		$or: [
			{ "constraints.usageLimit": { $exists: false } },
			{ "constraints.usageLimit": null },
			{ "constraints.usageLimit": { $lte: 0 } },
			{ $expr: { $lt: ["$constraints.usageCount", "$constraints.usageLimit"] } },
		],
	};
}

function uniqueOfferIds(offerIds: ReadonlyArray<string | Types.ObjectId>): string[] {
	return [...new Set(offerIds.map((id) => String(id).trim()).filter(Boolean))];
}

/**
 * Atomically reserve one redemption per offer — returns false if any limit is
 * exhausted. On failure the offers already incremented by this call are rolled
 * back (outside a transaction; inside one the caller's abort does it), so a
 * partial reservation never leaks usage.
 */
export async function incrementOfferUsageCounts(offerIds: ReadonlyArray<string | Types.ObjectId>, session?: ClientSession): Promise<boolean> {
	const uniqueIds = uniqueOfferIds(offerIds);
	if (!uniqueIds.length) {
		return true;
	}

	await connectDB();

	const incremented: string[] = [];
	for (const offerId of uniqueIds) {
		const updated = await Offer.findOneAndUpdate(
			{
				_id: offerId,
				isActive: true,
				...usageLimitFilter(),
			},
			{ $inc: { "constraints.usageCount": 1 } },
			{ session },
		).lean();
		if (!updated) {
			if (!session && incremented.length > 0) {
				await decrementOfferUsageCounts(incremented).catch((error: unknown) => {
					logger.error({ error, offerIds: incremented }, "Failed to roll back partial offer usage reservation");
				});
			}
			return false;
		}
		incremented.push(offerId);
	}

	return true;
}

/** Give back one redemption per offer (placement failed, or the order was cancelled/refunded). */
export async function decrementOfferUsageCounts(offerIds: ReadonlyArray<string | Types.ObjectId>): Promise<void> {
	const uniqueIds = uniqueOfferIds(offerIds);
	if (!uniqueIds.length) {
		return;
	}

	await connectDB();
	await Offer.updateMany({ _id: { $in: uniqueIds }, "constraints.usageCount": { $gt: 0 } }, { $inc: { "constraints.usageCount": -1 } });
}

/**
 * Release the offer redemptions an order consumed — at most once per order.
 * The `offerUsageReleased` flag is claimed atomically before the decrement.
 */
export async function releaseOfferUsageForOrder(orderId: Types.ObjectId | string): Promise<void> {
	const claimed = await Order.findOneAndUpdate(
		{ _id: orderId, offerUsageReleased: { $ne: true }, "offerUsageIds.0": { $exists: true } },
		{ $set: { offerUsageReleased: true } },
		{ new: false, projection: { offerUsageIds: 1, orderNumber: 1 } },
	).lean<{ offerUsageIds?: Types.ObjectId[]; orderNumber?: string }>();
	if (!claimed?.offerUsageIds?.length) {
		return;
	}
	try {
		await decrementOfferUsageCounts(claimed.offerUsageIds);
	} catch (error) {
		// Un-claim so a later transition (or a retry) can release it.
		await Order.updateOne({ _id: orderId }, { $unset: { offerUsageReleased: "" } }).catch(() => undefined);
		logger.error({ error, orderNumber: claimed.orderNumber }, "Failed to release offer usage for order");
	}
}
