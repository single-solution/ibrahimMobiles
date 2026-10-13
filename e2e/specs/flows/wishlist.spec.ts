/**
 * Wishlist for a signed-in customer: the heart toggles, survives a reload and
 * a fresh visit (server-side, not just local state), and can be removed.
 */

import { CATEGORIES, PHONES, PRODUCTS } from "../../seed";
import type { Page } from "@playwright/test";

import { expect, signInCustomer, test, visible } from "../../support/fixtures";

/** The toggle is optimistic — wait for the server write before reloading. */
function wishlistWrite(page: Page) {
	return page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account/wishlist" && response.request().method() !== "GET" && response.ok());
}

test("signed-in wishlist toggle persists across reloads and on the wishlist page", async ({ page }) => {
	const product = PRODUCTS.iphone15Pro;
	await signInCustomer(page, PHONES.wishlist);

	await page.goto(`/${CATEGORIES.phones.slug}/${product.slug}?grade=brand-new&storage=128gb`);
	const save = visible(page, "button", new RegExp(`^Save .*${product.name} to wishlist$`));
	await expect(save).toHaveAttribute("aria-pressed", "false");
	const remove = visible(page, "button", new RegExp(`^Remove .*${product.name} from wishlist$`));
	const saved = wishlistWrite(page);
	// A click before hydration is a no-op; retry until the toggle took (never double-toggles).
	await expect(async () => {
		if (!(await remove.isVisible())) await save.click();
		await expect(remove).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 });
	}).toPass();
	await saved;

	await page.reload();
	await expect(visible(page, "button", new RegExp(`^Remove .*${product.name} from wishlist$`))).toHaveAttribute("aria-pressed", "true");

	// The wishlist page is server-rendered from the customer's saved list.
	await page.goto("/account/wishlist");
	await expect(page.getByRole("heading", { level: 1, name: "Wishlist" })).toBeVisible();
	const card = page.getByRole("main").getByRole("listitem").filter({ hasText: product.name });
	await expect(card).toHaveCount(1);

	const removed = wishlistWrite(page);
	await card.getByRole("button", { name: new RegExp(`^Remove .*${product.name} from wishlist$`) }).click();
	await removed;
	await expect(card.getByRole("button", { name: new RegExp(`^Save .*${product.name} to wishlist$`) })).toBeVisible();
	await page.reload();
	await expect(page.getByRole("main").getByText("Nothing saved yet")).toBeVisible();
});
