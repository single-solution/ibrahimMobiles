import { pointsToRupees } from "../loyalty";
import { computeCourierShippingRupees } from "./shippingTotals";

/** Extra % added to the order subtotal when the customer pays cash on delivery. */
export function computeCodSurchargeRupees(subtotalRupees: number, codSurchargePercent: number): number {
	const percent = Math.max(0, codSurchargePercent);
	if (percent <= 0 || subtotalRupees <= 0) {
		return 0;
	}
	return Math.round((subtotalRupees * percent) / 100);
}

/**
 * Offer discount rounded to whole rupees (clamped to the subtotal) — the rule
 * checkout, the order API and the cart all share, so they show the same rupee.
 */
export function roundOfferDiscountRupees(subtotalRupees: number, offerDiscountRupees: number): number {
	return Math.min(Math.max(0, subtotalRupees), Math.max(0, Math.round(offerDiscountRupees)));
}

export interface CheckoutTotalsInput {
	/** Sum of list price × quantity. */
	subtotalRupees: number;
	/** Raw (possibly fractional) offer discount from `evaluateCartOffers`. */
	offerDiscountRupees: number;
	isCashOnDelivery: boolean;
	codSurchargePercent: number;
	isCourierDelivery: boolean;
	freeDeliveryThresholdRupees: number;
	courierFlatFeeRupees: number;
	offerGrantsFreeShipping: boolean;
	/** Points applied to this order (already validated/capped by the caller). */
	pointsRedeemed: number;
}

export interface CheckoutTotals {
	/** Offer discount rounded to whole rupees — what the order stores. */
	offerDiscountRupees: number;
	subtotalAfterOffersRupees: number;
	paymentSurchargeRupees: number;
	shippingRupees: number;
	pointsRedeemedRupees: number;
	totalRupees: number;
}

/**
 * Single source of truth for checkout arithmetic, used by the storefront
 * summary and the order API so both land on the same rupee. The offer
 * discount is rounded *first*; surcharge, shipping threshold and the loyalty
 * cap are all computed from that rounded post-offer subtotal.
 */
export function computeCheckoutTotals(input: CheckoutTotalsInput): CheckoutTotals {
	const subtotalRupees = Math.max(0, input.subtotalRupees);
	const offerDiscountRupees = roundOfferDiscountRupees(subtotalRupees, input.offerDiscountRupees);
	const subtotalAfterOffersRupees = subtotalRupees - offerDiscountRupees;
	const paymentSurchargeRupees = input.isCashOnDelivery ? computeCodSurchargeRupees(subtotalAfterOffersRupees, input.codSurchargePercent) : 0;
	const shippingRupees = computeCourierShippingRupees({
		isCourierDelivery: input.isCourierDelivery,
		subtotalAfterOffersRupees,
		freeDeliveryThresholdRupees: input.freeDeliveryThresholdRupees,
		courierFlatFeeRupees: input.courierFlatFeeRupees,
		offerGrantsFreeShipping: input.offerGrantsFreeShipping,
	});
	const pointsRedeemedRupees = pointsToRupees(Math.max(0, input.pointsRedeemed));
	const totalRupees = Math.max(0, subtotalAfterOffersRupees + shippingRupees + paymentSurchargeRupees - pointsRedeemedRupees);
	return {
		offerDiscountRupees,
		subtotalAfterOffersRupees,
		paymentSurchargeRupees,
		shippingRupees,
		pointsRedeemedRupees,
		totalRupees,
	};
}
