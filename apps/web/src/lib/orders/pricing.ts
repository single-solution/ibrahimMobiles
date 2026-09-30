/**
 * Pure, server-authoritative order pricing. The route loads products, offers
 * and the loyalty balance; everything here is deterministic over those inputs
 * (unit-tested in `pricing.test.ts`).
 *
 * The client computes the same numbers for display, but the discount that
 * actually bills the customer is re-evaluated here from live offer documents
 * so a tampered cart can't claim a discount that doesn't apply.
 */

import type { ProductAttributes, VariantAttributes } from "@store/db";
import {
	computeCheckoutTotals,
	evaluateCartOffers,
	isOfferEligible,
	LOYALTY_MIN_REDEEM,
	maxRedeemable,
	pointsEarnedFor,
	validateSubmittedCatalogOfferLock,
	type ActiveOffer,
	type CheckoutTotals,
	type EvaluatableItem,
	type OfferPaymentMethod,
} from "@store/shared";
import type { Types } from "mongoose";

export interface ResolvedItem {
	productDoc: Pick<ProductAttributes, "name" | "categorySlug" | "brandSlug"> & Partial<Pick<ProductAttributes, "slug" | "images">> & { _id: Types.ObjectId | string };
	variant: Pick<VariantAttributes, "priceRupees" | "gradeSlug" | "attributes"> & Partial<Pick<VariantAttributes, "warrantyDays">> & { _id: Types.ObjectId | string };
	quantity: number;
	appliedOfferId?: string;
	appliedOfferTitle?: string;
	appliedOfferLockedAt?: Date;
}

export interface PricingSettings {
	codSurchargePercent: number;
	freeDeliveryThresholdRupees: number;
	courierFlatFeeRupees: number;
	loyaltyEarnPercent: number;
}

export interface PriceOrderInput {
	items: ResolvedItem[];
	/** Active offers for the storefront (unfiltered by schedule — the evaluator gates). */
	activeOffers: ActiveOffer[];
	/** Offers referenced by line locks, as loaded from the DB (active flag already applied). */
	lockedOffers: ActiveOffer[];
	paymentMethod: OfferPaymentMethod;
	isCashOnDelivery: boolean;
	isCourierDelivery: boolean;
	settings: PricingSettings;
	pointsRedeemed: number;
	/** Loyalty balance, or null when the customer has no account. */
	loyaltyBalance: number | null;
}

export interface PricedOrder {
	subtotalRupees: number;
	totals: CheckoutTotals;
	pointsEarned: number;
	pointsRedeemed: number;
	/** Offers whose usage counter placement must reserve. */
	appliedOfferIds: string[];
	/** Product names whose stale deal lock was dropped (line priced normally). */
	droppedOfferLocks: string[];
}

export function lineKey(line: Pick<ResolvedItem, "productDoc" | "variant">): string {
	return `${line.productDoc._id.toString()}:${line.variant._id.toString()}`;
}

export function buildEvaluatableItems(items: ResolvedItem[]): EvaluatableItem[] {
	return items.map((line) => ({
		id: lineKey(line),
		productId: line.productDoc._id.toString(),
		variantId: line.variant._id.toString(),
		categorySlug: line.productDoc.categorySlug,
		brandSlug: line.productDoc.brandSlug,
		gradeSlug: line.variant.gradeSlug ?? "",
		price: line.variant.priceRupees,
		quantity: line.quantity,
		attributes: line.variant.attributes ?? {},
	}));
}

function dropOfferLock(line: ResolvedItem, dropped: string[]) {
	line.appliedOfferId = undefined;
	line.appliedOfferTitle = undefined;
	line.appliedOfferLockedAt = undefined;
	dropped.push(line.productDoc.name);
}

/**
 * Price the order. Mutates `items` only to drop stale deal locks (a lock
 * that ended, was removed or no longer matches) — rather than blocking
 * checkout, such a line is priced normally and reported in
 * `droppedOfferLocks`. Returns `{ error }` for a request the server rejects.
 */
export function priceOrder(input: PriceOrderInput): PricedOrder | { error: string } {
	const { items, settings } = input;
	const subtotalRupees = items.reduce((sum, line) => sum + line.variant.priceRupees * line.quantity, 0);
	const evaluatableItems = buildEvaluatableItems(items);

	const lockedCatalogOffers = input.lockedOffers.filter((offer) => isOfferEligible(offer));
	const lockedOfferById = new Map(lockedCatalogOffers.map((offer) => [offer.id, offer]));

	const droppedOfferLocks: string[] = [];
	for (const line of items) {
		if (!line.appliedOfferId) {
			continue;
		}
		const item = evaluatableItems.find((entry) => entry.id === lineKey(line));
		const offer = lockedOfferById.get(line.appliedOfferId);
		const validationError = item
			? validateSubmittedCatalogOfferLock(line.appliedOfferId, item, offer, { cartTotal: item.price * item.quantity })
			: "Could not validate applied offer for a cart line.";
		if (validationError) {
			dropOfferLock(line, droppedOfferLocks);
			continue;
		}
		line.appliedOfferTitle = offer?.title;
	}
	const lineOfferIds = Object.fromEntries(items.filter((line) => line.appliedOfferId).map((line) => [lineKey(line), line.appliedOfferId]));

	const offerPricing = evaluateCartOffers(evaluatableItems, input.activeOffers, {
		paymentMethod: input.paymentMethod,
		lineOfferIds,
		lockedCatalogOffers,
	});
	if (Math.round(offerPricing.totalDiscount) > subtotalRupees) {
		return { error: "Invalid offer discount for this cart." };
	}

	for (const line of items) {
		if (line.appliedOfferId && !offerPricing.appliedOfferIds.includes(line.appliedOfferId)) {
			// Evaluated without the lock (e.g. quantity no longer qualifies) — the
			// line is already priced normally; just don't record the lock.
			dropOfferLock(line, droppedOfferLocks);
		}
	}

	const totalsFor = (pointsRedeemed: number) =>
		computeCheckoutTotals({
			subtotalRupees,
			offerDiscountRupees: offerPricing.totalDiscount,
			isCashOnDelivery: input.isCashOnDelivery,
			codSurchargePercent: settings.codSurchargePercent,
			isCourierDelivery: input.isCourierDelivery,
			freeDeliveryThresholdRupees: settings.freeDeliveryThresholdRupees,
			courierFlatFeeRupees: settings.courierFlatFeeRupees,
			offerGrantsFreeShipping: offerPricing.freeShipping,
			pointsRedeemed,
		});

	const pointsRedeemed = input.pointsRedeemed;
	if (pointsRedeemed > 0) {
		const loyaltyError = validateLoyaltyRedemption({
			pointsRedeemed,
			loyaltyBalance: input.loyaltyBalance,
			isLoyaltyPointsAllowed: offerPricing.isLoyaltyPointsAllowed,
			subtotalAfterOffersRupees: totalsFor(0).subtotalAfterOffersRupees,
		});
		if (loyaltyError) {
			return { error: loyaltyError };
		}
	}

	const totals = totalsFor(pointsRedeemed);
	return {
		subtotalRupees,
		totals,
		// Earn on the payable order total (merchandise after offers + fees − redemption).
		pointsEarned: pointsEarnedFor(totals.totalRupees, settings.loyaltyEarnPercent),
		pointsRedeemed,
		appliedOfferIds: offerPricing.appliedOfferIds,
		droppedOfferLocks,
	};
}

/** Loyalty redemption rules — null when `pointsRedeemed` may be applied. */
export function validateLoyaltyRedemption(input: {
	pointsRedeemed: number;
	loyaltyBalance: number | null;
	isLoyaltyPointsAllowed: boolean;
	subtotalAfterOffersRupees: number;
}): string | null {
	const { pointsRedeemed } = input;
	if (pointsRedeemed <= 0) {
		return null;
	}
	if (input.loyaltyBalance === null) {
		return "No loyalty balance is available for this customer.";
	}
	if (pointsRedeemed < LOYALTY_MIN_REDEEM) {
		return `Redeem at least ${LOYALTY_MIN_REDEEM} points or leave redemption off.`;
	}
	if (!input.isLoyaltyPointsAllowed) {
		return "Loyalty points can't be combined with the current offers.";
	}
	const maxRedeemablePoints = maxRedeemable(input.subtotalAfterOffersRupees, input.loyaltyBalance);
	if (pointsRedeemed > maxRedeemablePoints) {
		return `You can redeem up to ${maxRedeemablePoints} points on this order.`;
	}
	return null;
}
