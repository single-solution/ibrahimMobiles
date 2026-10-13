/**
 * Cookie consent: with a Meta pixel configured (seed) the banner is shown to
 * a first-time visitor, "Reject all" never loads the Meta script, and the
 * choice sticks. "Accept all" is the positive control proving the pixel
 * would otherwise load (the request is still blocked by the hermetic router).
 */

import { CATEGORIES } from "../../seed";
import { expect, test } from "../../support/fixtures";

const META_SCRIPT = /connect\.facebook\.net\/.*fbevents\.js/;

test.use({ consentCookie: false });

test.describe("consent banner", () => {
	test("shows when a pixel is configured; Reject all loads no Meta script", async ({ page, blockedRequests }) => {
		await page.goto(`/${CATEGORIES.phones.slug}`);
		const banner = page.getByRole("dialog", { name: "Your privacy choices" });
		await expect(banner).toBeVisible();
		await expect(banner.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/policies/privacy");

		await banner.getByRole("button", { name: "Reject all" }).click();
		await expect(banner).toBeHidden();
		const consent = (await page.context().cookies()).find((cookie) => cookie.name === "consent");
		expect(consent?.value).toMatch(/^v1\.a0\.m0\./);

		// Navigate around: still no banner, no pixel script, no fbq global.
		await page.reload();
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(banner).toBeHidden();
		expect(await page.evaluate(() => typeof (window as unknown as { fbq?: unknown }).fbq)).toBe("undefined");
		await expect(page.locator('script[src*="connect.facebook.net"]')).toHaveCount(0);
		expect(blockedRequests.filter((url) => META_SCRIPT.test(url))).toEqual([]);
	});

	test("Accept all loads the Meta pixel (positive control)", async ({ page, blockedRequests }) => {
		await page.goto(`/${CATEGORIES.phones.slug}`);
		await page.getByRole("dialog", { name: "Your privacy choices" }).getByRole("button", { name: "Accept all" }).click();
		await expect.poll(() => blockedRequests.some((url) => META_SCRIPT.test(url)), { message: "Meta pixel requested after Accept all" }).toBe(true);
	});
});
