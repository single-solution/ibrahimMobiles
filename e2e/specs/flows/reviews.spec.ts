/**
 * Product review lifecycle: a delivered order can be reviewed from the
 * account → the review waits in admin moderation → approval publishes it on
 * the PDP (cross-app cache bust).
 *
 * The admin fulfilment path itself is covered by `admin-orders.spec.ts`; here
 * the order is moved to `delivered` directly in the test database to keep the
 * spec focused on reviews.
 */

import { CATEGORIES, PHONES, PRODUCTS } from "../../seed";
import { openAdminPage } from "../../support/admin";
import { placeOrder } from "../../support/checkout";
import { findOrder, getDb } from "../../support/db";
import { expect, test } from "../../support/fixtures";

test("review a delivered order → pending in admin → approve → shown on the PDP", async ({ page, browser }) => {
	const product = PRODUCTS.ankerCable;
	const pdpPath = `/${CATEGORIES.accessories.slug}/${product.slug}`;
	const reviewBody = `Solid braided cable, charges at full speed. E2E ${Date.now()}`;

	const { orderNumber } = await placeOrder(page, {
		productPath: `${pdpPath}?grade=new`,
		phone: PHONES.review,
		payment: "Cash on delivery",
		delivery: "pickup",
	});

	// Not reviewable until delivered.
	await page.goto(`/account/orders/${encodeURIComponent(orderNumber)}`);
	await expect(page.getByRole("heading", { name: "Review your items" })).toHaveCount(0);

	const db = await getDb();
	await db.collection("orders").updateOne({ orderNumber }, { $set: { status: "delivered", deliveredAt: new Date() } });
	expect((await findOrder(orderNumber))?.status).toBe("delivered");

	await page.reload();
	await expect(page.getByRole("heading", { name: "Review your items" })).toBeVisible();
	const rating = page.getByRole("radiogroup", { name: `Your rating for ${product.name}` });
	await rating.locator("label").filter({ hasText: "5 stars" }).click();
	await expect(rating.getByRole("radio", { name: "5 stars" })).toBeChecked();
	await page.getByRole("textbox", { name: "Title (optional)" }).fill("Great cable");
	await page.getByRole("textbox", { name: "Your review" }).fill(reviewBody);
	await page.getByRole("button", { name: "Submit review" }).click();
	await expect(page.getByRole("status").filter({ hasText: "Your review is waiting for approval" })).toBeVisible();

	await expect.poll(async () => (await db.collection("reviews").findOne({ body: reviewBody }))?.status).toBe("pending");

	// Not public while pending.
	const pdpHtml = await (await page.request.get(pdpPath)).text();
	expect(pdpHtml).not.toContain(reviewBody);

	const admin = await openAdminPage(browser, "owner");
	await admin.goto("/reviews");
	const row = admin.getByRole("listitem").filter({ hasText: reviewBody });
	await expect(row).toBeVisible();
	await expect(row.getByLabel("5 out of 5 stars")).toBeVisible();
	await row.getByRole("button", { name: "Approve" }).click();
	await expect.poll(async () => (await db.collection("reviews").findOne({ body: reviewBody }))?.status).toBe("approved");
	await admin.context().close();

	// Approval busts the storefront catalog cache; the PDP shows the review.
	await expect(async () => {
		await page.goto(pdpPath);
		await expect(page.getByRole("region", { name: new RegExp(`^Reviews of the .*${product.name}$`) })).toBeVisible({ timeout: 2_000 });
	}).toPass({ timeout: 20_000 });
	await expect(page.getByRole("region", { name: new RegExp(`^Reviews of the .*${product.name}$`) }).getByText(reviewBody)).toBeVisible();

	await page.goto(`/account/orders/${encodeURIComponent(orderNumber)}`);
	await expect(page.getByRole("status").filter({ hasText: "You rated it 5/5" })).toContainText("Published on the product page");
});
