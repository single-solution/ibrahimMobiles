/**
 * Offer total parity: the total the checkout shows (client-side offer
 * evaluation) is exactly what the server charges when it re-prices the cart.
 */

import { CATEGORIES, OFFER, PHONES, PRODUCTS, STORE } from "../../seed";
import { placeOrder, summaryRowAmount } from "../../support/checkout";
import { findOrder } from "../../support/db";
import { expect, test } from "../../support/fixtures";

test("checkout total with an automatic offer equals the server order total", async ({ page }) => {
	const product = PRODUCTS.ankerPowerCore;
	const price = product.variants[0].priceRupees;

	const expectedDiscount = (price * OFFER.percent) / 100;
	const dealPrice = `Rs ${Math.round(price - expectedDiscount).toLocaleString("en-PK")}`;

	// Offers price client-side: wait for the deal price (as a shopper would see it) before adding.
	// Server rule: the discount is rounded first (`computeCheckoutTotals`).
	const afterOffer = price - Math.round(expectedDiscount);
	const { orderNumber, displayedTotal, displayedDiscount } = await placeOrder(page, {
		productPath: `/${CATEGORIES.accessories.slug}/${product.slug}?grade=new`,
		phone: PHONES.offerParity,
		payment: "Cash on delivery",
		pdpReadyText: dealPrice,
		// Cart shows the same rounded post-offer amount checkout and the server use (no rupee drift).
		onCart: async (cart) => {
			await expect.poll(() => summaryRowAmount(cart, "Total")).toBe(afterOffer);
		},
	});

	expect(Math.abs(displayedDiscount - expectedDiscount)).toBeLessThanOrEqual(1);

	const order = await findOrder(orderNumber);
	const totals = order?.totals as { subtotalRupees: number; shippingRupees: number; discountRupees: number; paymentSurchargeRupees: number; totalRupees: number };
	expect(totals.totalRupees).toBe(displayedTotal);
	expect(totals.discountRupees).toBe(displayedDiscount);
	expect(totals.subtotalRupees).toBe(price);
	// Below the free-delivery threshold → flat courier fee; COD adds its surcharge.
	expect(totals.shippingRupees).toBe(STORE.courierFlatFeeRupees);
	expect(totals.paymentSurchargeRupees).toBeGreaterThan(0);
	expect(totals.totalRupees).toBe(totals.subtotalRupees - totals.discountRupees + totals.shippingRupees + totals.paymentSurchargeRupees);
	expect(totals.subtotalRupees - totals.discountRupees).toBe(afterOffer);
});
