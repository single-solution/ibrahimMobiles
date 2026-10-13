/**
 * Cash-on-delivery checkout end to end, then the customer cancels a second
 * COD order and the reserved stock comes back.
 */

import { PHONES, PRODUCTS } from "../../seed";
import { placeOrder } from "../../support/checkout";
import { findOrder, variantStock } from "../../support/db";
import { expect, test } from "../../support/fixtures";

test.describe("checkout — cash on delivery", () => {
	test("OTP sign-in at checkout, place order, see it in the account, stock decremented", async ({ page }) => {
		const product = PRODUCTS.galaxyS24;
		const before = await variantStock(product.slug);

		const { orderNumber, displayedTotal } = await placeOrder(page, {
			productPath: `/phones/${product.slug}?grade=brand-new&storage=256gb`,
			phone: PHONES.checkoutCod,
			payment: "Cash on delivery",
		});

		const order = await findOrder(orderNumber);
		expect(order?.status).toBe("awaiting-confirmation");
		expect(order?.payment).toBe("cod");
		expect(order?.address?.city).toBe("Lahore");
		expect(order?.totals.totalRupees).toBe(displayedTotal);
		expect((await variantStock(product.slug)).quantity).toBe(before.quantity - 1);

		await page.goto("/account");
		const row = page.getByRole("main").getByRole("link", { name: new RegExp(orderNumber) });
		await expect(row).toBeVisible();
		await expect(row).toContainText("Awaiting confirmation");
	});

	test("customer cancels an awaiting-confirmation order and stock is restored", async ({ page }) => {
		const product = PRODUCTS.galaxyA55;
		const before = await variantStock(product.slug);

		const { orderNumber } = await placeOrder(page, {
			productPath: `/phones/${product.slug}?grade=brand-new&storage=128gb`,
			phone: PHONES.cancel,
			payment: "Cash on delivery",
		});
		expect((await variantStock(product.slug)).quantity).toBe(before.quantity - 1);

		await page.goto(`/account/orders/${encodeURIComponent(orderNumber)}`);
		page.once("dialog", (dialog) => void dialog.accept());
		await page.getByRole("button", { name: "Cancel order" }).click();
		await expect(page.getByRole("main").getByText("Cancelled").first()).toBeVisible();

		await expect.poll(async () => (await findOrder(orderNumber))?.status).toBe("cancelled");
		expect((await variantStock(product.slug)).quantity).toBe(before.quantity);
	});
});
