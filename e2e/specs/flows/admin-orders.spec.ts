/**
 * Cross-app order flows: the customer orders on the storefront, staff move
 * the order through the admin, the customer sees the result.
 */

import { PHONES, PRODUCTS, VALID_IMEI } from "../../seed";
import { advanceTo, openAdminOrder } from "../../support/admin";
import { placeOrder } from "../../support/checkout";
import { findOrder, loyaltyBalance } from "../../support/db";
import { expect, test } from "../../support/fixtures";

test.describe("admin order handling", () => {
	test("bank transfer: pending payment → admin records payment & confirms → customer sees confirmed", async ({ page, browser }) => {
		const { orderNumber, displayedTotal } = await placeOrder(page, {
			productPath: `/phones/${PRODUCTS.iphone13.slug}?grade=like-new&storage=128gb`,
			phone: PHONES.bankTransfer,
			payment: "Bank transfer",
		});
		expect((await findOrder(orderNumber))?.status).toBe("pending-payment");

		await page.goto(`/account/orders/${encodeURIComponent(orderNumber)}`);
		await expect(page.getByRole("main").getByText(/Awaiting (bank transfer|payment)/).first()).toBeVisible();

		const admin = await openAdminOrder(browser, orderNumber);
		await admin.getByRole("button", { name: "Record payment & confirm" }).click();
		const dialog = admin.getByRole("dialog");
		await expect(dialog.getByLabel("Amount")).toHaveValue(String(displayedTotal));
		await dialog.getByRole("button", { name: "Record & confirm order" }).click();
		await expect.poll(async () => (await findOrder(orderNumber))?.status).toBe("confirmed");
		const order = await findOrder(orderNumber);
		expect(order?.payments?.[0]?.amount).toBe(displayedTotal);
		await admin.context().close();

		await page.reload();
		await expect(page.getByRole("main").getByText("Confirmed").first()).toBeVisible();
	});

	test("status path: confirmed → packed → IMEI → dispatched with tracking → delivered → loyalty credited", async ({ page, browser }) => {
		const { orderNumber } = await placeOrder(page, {
			productPath: `/phones/${PRODUCTS.pixel8.slug}?grade=brand-new&storage=128gb`,
			phone: PHONES.statusPath,
			payment: "Cash on delivery",
		});
		const pointsEarned = (await findOrder(orderNumber))?.pointsEarned as number;
		expect(pointsEarned).toBeGreaterThan(0);
		const balanceBefore = await loyaltyBalance(PHONES.statusPath);

		const admin = await openAdminOrder(browser, orderNumber);
		await advanceTo(admin, orderNumber, "Confirmed", "confirmed");

		// Packing needs a dispatch video; saving the link packs the order.
		await admin.getByRole("button", { name: "Order packed", exact: true }).click();
		await admin.getByPlaceholder(/YouTube/).fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
		await admin.getByRole("button", { name: "Use link" }).click();
		await expect.poll(async () => (await findOrder(orderNumber))?.status).toBe("packed");

		// Dispatch is refused until every phone has an IMEI.
		await admin.getByRole("button", { name: "Dispatched", exact: true }).click();
		await expect(admin.getByText(/Enter an IMEI \/ serial for every unit before dispatching/).locator("visible=true").first()).toBeVisible();
		expect((await findOrder(orderNumber))?.status).toBe("packed");

		const imei = admin.getByLabel("IMEI / serial");
		await imei.fill("490154203237519"); // bad Luhn digit
		await expect(admin.getByRole("button", { name: "Save IMEI / serials" })).toBeDisabled();
		await imei.fill(VALID_IMEI);
		await admin.getByRole("button", { name: "Save IMEI / serials" }).click();
		await expect.poll(async () => (await findOrder(orderNumber))?.items?.[0]?.serials).toEqual([VALID_IMEI]);

		// The tracking editor remounts when the refreshed order (after the IMEI save)
		// lands, so retry the whole edit until it is persisted.
		await expect(async () => {
			await admin.getByLabel("Courier").click();
			await admin.getByRole("listbox").getByRole("option", { name: "TCS", exact: true }).click({ timeout: 2_000 });
			await admin.getByLabel("Tracking number").fill("TCS-E2E-778899");
			await admin.getByRole("button", { name: "Save tracking" }).click({ timeout: 2_000 });
			await expect.poll(async () => (await findOrder(orderNumber))?.trackingNumber, { timeout: 3_000 }).toBe("TCS-E2E-778899");
		}).toPass();

		await advanceTo(admin, orderNumber, "Dispatched", "dispatched");
		expect((await findOrder(orderNumber))?.courier).toBe("tcs");
		await advanceTo(admin, orderNumber, "Delivered", "delivered");
		await admin.context().close();

		await expect.poll(() => loyaltyBalance(PHONES.statusPath)).toBe(balanceBefore + pointsEarned);

		await page.goto("/account");
		await expect(page.getByRole("main").getByText(`${pointsEarned.toLocaleString("en-PK")} lifetime`)).toBeVisible();
		await page.goto(`/account/orders/${encodeURIComponent(orderNumber)}`);
		await expect(page.getByRole("main").getByText("Delivered").first()).toBeVisible();
		await expect(page.getByRole("main").getByText("TCS-E2E-778899").first()).toBeVisible();
	});
});
