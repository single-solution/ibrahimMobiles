/**
 * Policy pages: default documents render with store variables filled in and
 * are linked from the footer.
 */

import { STORE } from "../../seed";
import { expect, test } from "../../support/fixtures";

test("returns policy renders the default document with store variables filled in", async ({ page }) => {
	const response = await page.goto("/policies/returns");
	expect(response?.status()).toBe(200);
	await expect(page).toHaveTitle(new RegExp(STORE.siteName));
	await expect(page.getByRole("heading", { level: 1, name: "Returns & refunds" })).toBeVisible();
	const article = page.getByRole("article");
	await expect(article.getByRole("heading", { level: 2 }).first()).toBeVisible();
	await expect(article).toContainText(/within \d+ days of delivery/);
	// Template placeholders never leak to customers.
	await expect(article).not.toContainText("{{");
	await expect(page.getByRole("complementary", { name: "Other policies" }).getByRole("link", { name: "Privacy policy" })).toBeVisible();
});

test("footer links to the published policies", async ({ page }) => {
	await page.goto("/policies/privacy");
	await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
	const footer = page.getByRole("contentinfo");
	await expect(footer.getByRole("link", { name: "Terms & conditions" })).toHaveAttribute("href", "/policies/terms");
});

test("unknown policy slug is a 404", async ({ page }) => {
	const response = await page.goto("/policies/no-such-policy");
	expect(response?.status()).toBe(404);
});
