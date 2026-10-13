/**
 * Admin-side helpers for cross-app specs: open a second browser context with a
 * saved staff session (from `auth.setup.ts`) next to the customer's page.
 */

import type { Browser, Page } from "@playwright/test";

import { findOrder } from "./db";
import { ADMIN_URL, AUTH_STATE } from "./env";
import { expect } from "./fixtures";

/** New page in its own context, signed in as `role`, based at the admin URL. */
export async function openAdminPage(browser: Browser, role: keyof typeof AUTH_STATE = "owner"): Promise<Page> {
	const context = await browser.newContext({ storageState: AUTH_STATE[role], baseURL: ADMIN_URL });
	return context.newPage();
}

/** Deep-link the owner into an order's detail panel. */
export async function openAdminOrder(browser: Browser, orderNumber: string): Promise<Page> {
	const order = await findOrder(orderNumber);
	expect(order, `order ${orderNumber} in the database`).toBeTruthy();
	const admin = await openAdminPage(browser, "owner");
	await admin.goto(`/orders?order=${String(order!._id)}`);
	// The deep-linked order — not merely the newest one — is the one open.
	await expect(admin.getByRole("main").locator("header").filter({ hasText: orderNumber })).toBeVisible();
	return admin;
}

/** Click a fulfilment-stepper step and wait for the persisted status. */
export async function advanceTo(admin: Page, orderNumber: string, label: string, status: string): Promise<void> {
	await admin.getByRole("button", { name: label, exact: true }).first().click();
	await expect.poll(async () => (await findOrder(orderNumber))?.status, { message: `order → ${status}` }).toBe(status);
}
