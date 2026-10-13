/**
 * Storefront purchase helpers shared by the order-flow specs.
 */

import type { Page } from "@playwright/test";

import { completeOtpSignIn, expect, rupees, visible } from "./fixtures";

export interface PlaceOrderOptions {
	/** PDP path incl. the variant query, e.g. `/phones/galaxy-s24?grade=brand-new&storage=256gb`. */
	productPath: string;
	phone: string;
	payment: "Cash on delivery" | "Bank transfer";
	delivery?: "courier" | "pickup";
	fullName?: string;
	city?: string;
	/** Visible PDP text to wait for before adding (e.g. an offer price that loads client-side). */
	pdpReadyText?: string | RegExp;
	/** Extra assertions on the `/cart` page before proceeding to checkout. */
	onCart?: (page: Page) => Promise<void>;
}

export interface PlacedOrder {
	orderNumber: string;
	/** Total the checkout summary displayed right before "Place order". */
	displayedTotal: number;
	/** "Offers discount" row of the summary (0 when no offer applied). */
	displayedDiscount: number;
}

/** Amount on a checkout / cart summary row ("Subtotal", "Offers discount", …), or 0 when absent. */
export async function summaryRowAmount(page: Page, label: string): Promise<number> {
	const row = page.getByText(label, { exact: true }).locator("visible=true").locator("..");
	if ((await row.count()) === 0) return 0;
	return rupees(await row.first().innerText());
}

export async function addToCart(page: Page, productPath: string, readyText?: string | RegExp): Promise<void> {
	await page.goto(productPath);
	if (readyText) {
		await expect(page.getByRole("main").getByText(readyText).first()).toBeVisible();
	}
	await visible(page, "button", "Add to cart").click();
	await expect(visible(page, "button", /^Added/)).toBeVisible();
}

/**
 * PDP → cart → checkout → (OTP sign-in when signed out) → address → payment
 * → place order → success page.
 */
export async function placeOrder(page: Page, options: PlaceOrderOptions): Promise<PlacedOrder> {
	const { productPath, phone, payment, delivery = "courier", fullName = "E2E Customer", city = "Lahore", pdpReadyText, onCart } = options;
	await addToCart(page, productPath, pdpReadyText);

	await page.goto("/cart");
	await onCart?.(page);
	await page.getByRole("link", { name: "Proceed to checkout" }).click();
	await expect(page).toHaveURL(/\/checkout$/);
	await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible();

	const nameField = page.getByLabel("Full name");
	if (!(await nameField.isVisible())) {
		await completeOtpSignIn(page, phone);
	}
	await expect(nameField).toBeVisible();

	await nameField.fill(fullName);
	if (delivery === "courier") {
		await page.getByRole("button", { name: /Door delivery/ }).click();
		await page.getByLabel("Delivery address").fill("House 12, Street 3, Model Town");
		await page.getByLabel("City", { exact: false }).first().fill(city);
	} else {
		await page.getByRole("button", { name: /Pickup at our store/ }).click();
	}
	const paymentTile = page.getByRole("button", { name: new RegExp(`^${payment}`) });
	await paymentTile.click();
	await expect(paymentTile).toHaveAttribute("aria-pressed", "true");

	const placeButton = page.getByRole("button", { name: "Place order" });
	// Offers/reconciliation settle before the button enables.
	await expect(placeButton).toBeEnabled();
	const displayedTotal = rupees(await page.getByTestId("checkout-total").locator("visible=true").first().innerText());
	const displayedDiscount = await summaryRowAmount(page, "Offers discount");

	await placeButton.click();
	await expect(page).toHaveURL(/\/checkout\/success\?/);
	await expect(page.getByRole("heading", { level: 1, name: "Thank you, your order is in." })).toBeVisible();
	const orderNumber = new URL(page.url()).searchParams.get("order");
	expect(orderNumber, "order number in the success URL").toBeTruthy();
	return { orderNumber: orderNumber!, displayedTotal, displayedDiscount };
}
