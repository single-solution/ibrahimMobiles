/**
 * Role-based access in the admin: support_staff can work orders but cannot
 * reach Settings or Team — neither the pages, the nav links, nor the APIs.
 */

import { ADMIN_URL, AUTH_STATE } from "../../support/env";
import { expect, test } from "../../support/fixtures";

test.describe("support_staff", () => {
	test.use({ storageState: AUTH_STATE.support });

	test("has no Settings / Team navigation but can open Orders", async ({ page }) => {
		await page.goto("/");
		const nav = page.getByRole("complementary").getByRole("navigation");
		await expect(nav.getByRole("link", { name: "Orders" })).toBeVisible();
		await expect(nav.getByRole("link", { name: "Settings" })).toHaveCount(0);
		await expect(nav.getByRole("link", { name: "Team & roles" })).toHaveCount(0);

		await page.goto("/orders");
		await expect(page).toHaveURL(/\/orders$|\/orders\?/);
	});

	for (const path of ["/settings", "/team"]) {
		test(`is redirected away from ${path}`, async ({ page }) => {
			await page.goto(path);
			await expect(page).toHaveURL(/\/\?access=denied$/);
		});
	}

	test("gets 403 from the settings and team APIs", async ({ page }) => {
		for (const path of ["/api/settings", "/api/team"]) {
			const response = await page.request.get(path);
			expect(response.status(), path).toBe(403);
		}
		const write = await page.request.put("/api/settings", { data: { siteName: "Hijacked" }, headers: { origin: ADMIN_URL } });
		expect(write.status()).toBe(403);
	});
});

test.describe("owner", () => {
	test.use({ storageState: AUTH_STATE.owner });

	test("can open Settings and Team", async ({ page }) => {
		for (const path of ["/settings", "/team"]) {
			await page.goto(path);
			await expect(page).toHaveURL(new RegExp(`${path}(\\?.*)?$`));
		}
		const nav = page.getByRole("complementary").getByRole("navigation");
		await expect(nav.getByRole("link", { name: "Settings" })).toBeVisible();
		await expect(nav.getByRole("link", { name: "Team & roles" })).toBeVisible();
	});
});
