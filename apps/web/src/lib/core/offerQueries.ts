/** Storefront offer queries (homepage strip, `/deals`, cart/checkout notices). */

import { Offer as OfferModel, connectDB } from "@store/db";
import { isCatalogDealOffer, isCheckoutNoticeOffer, isOfferEligible, toActiveOffer, type ActiveOffer, type Offer } from "@store/shared";

import { toOffer, type OfferLean } from "@/lib/core/serializers";

/** Default "active offers" cap for the homepage offer strip. */
const DEFAULT_OFFER_LIMIT = 12;

/**
 * Active offers in display order. Filters to the schedule's date window
 * (`schedule.startDate`/`endDate`) so a promo only renders once it has
 * started and disappears the moment it ends. Recurring day/time rules
 * are evaluated at checkout, not for storefront visibility.
 */
async function loadScheduledActiveOfferDocs(): Promise<OfferLean[]> {
	await connectDB();
	const now = new Date();
	return OfferModel.find({
		isActive: true,
		$and: [
			{
				$or: [{ "schedule.startDate": { $exists: false } }, { "schedule.startDate": null }, { "schedule.startDate": { $lte: now } }],
			},
			{
				$or: [{ "schedule.endDate": { $exists: false } }, { "schedule.endDate": null }, { "schedule.endDate": { $gt: now } }],
			},
		],
	})
		.sort({ sortOrder: 1, createdAt: -1, _id: 1 })
		.limit(DEFAULT_OFFER_LIMIT)
		.lean<OfferLean[]>();
}

export async function getOffers(): Promise<Offer[]> {
	const offers = await loadScheduledActiveOfferDocs();
	return offers.map(toOffer);
}

/** Eligible active offers with full pricing rules — same source as checkout. */
export async function getActiveOffers(): Promise<ActiveOffer[]> {
	const offers = await loadScheduledActiveOfferDocs();
	return offers.map(toActiveOffer).filter((offer) => isOfferEligible(offer));
}

/** Scoped catalog live offers — `/deals` buttons and shop hero CTAs. */
export async function getCatalogDeals(): Promise<Offer[]> {
	const offers = await loadScheduledActiveOfferDocs();
	return offers.filter((offer) => isCatalogDealOffer(toActiveOffer(offer))).map(toOffer);
}

/** Cart-total / payment-method live offers — notice chips on `/deals` header, cart, and checkout. */
export async function getCheckoutNoticeOffers(): Promise<Offer[]> {
	const offers = await loadScheduledActiveOfferDocs();
	return offers.filter((offer) => isCheckoutNoticeOffer(toActiveOffer(offer))).map(toOffer);
}
