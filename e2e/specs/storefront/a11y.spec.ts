/**
 * Baseline accessibility on key storefront pages (desktop + mobile):
 * exactly one h1, the core landmarks, and every visible button / link /
 * form control / image has an accessible name. Not a full audit — a
 * regression net for the structural basics.
 */

import type { Page } from "@playwright/test";

import { CATEGORIES, PRODUCTS } from "../../seed";
import { expect, test } from "../../support/fixtures";

const PAGES = [
	{ name: "category listing", path: `/${CATEGORIES.phones.slug}` },
	{ name: "product page", path: `/${CATEGORIES.phones.slug}/${PRODUCTS.iphone15Pro.slug}?grade=brand-new&storage=128gb` },
	{ name: "cart", path: "/cart" },
	{ name: "sign-in", path: "/account/sign-in" },
	{ name: "policy", path: "/policies/privacy" },
];

/** Visible interactive elements / images without an accessible name (approximation of the accname algorithm). */
function unlabelledElements(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const isVisible = (element: Element) => {
			const rect = element.getBoundingClientRect();
			const style = getComputedStyle(element);
			return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none" && !element.closest("[aria-hidden='true'],[inert]");
		};
		const nameOf = (element: Element): string => {
			const labelledBy = element.getAttribute("aria-labelledby");
			const byIds = labelledBy
				? labelledBy
						.split(/\s+/)
						.map((id) => document.getElementById(id)?.textContent ?? "")
						.join(" ")
				: "";
			const labels = "labels" in element ? Array.from((element as HTMLInputElement).labels ?? []).map((label) => label.textContent ?? "") : [];
			const imgAlts = Array.from(element.querySelectorAll("img[alt]")).map((img) => img.getAttribute("alt") ?? "");
			return [element.getAttribute("aria-label"), byIds, ...labels, element.getAttribute("title"), element.getAttribute("placeholder"), element.textContent, ...imgAlts]
				.filter(Boolean)
				.join(" ")
				.trim();
		};
		const offenders: string[] = [];
		for (const element of document.querySelectorAll("button, a[href], [role='button'], input:not([type='hidden']), select, textarea")) {
			if (!isVisible(element)) continue;
			if (element instanceof HTMLInputElement && ["submit", "button", "reset"].includes(element.type) && element.value) continue;
			if (!nameOf(element)) offenders.push(element.outerHTML.slice(0, 160));
		}
		for (const img of document.querySelectorAll("img")) {
			if (isVisible(img) && !img.hasAttribute("alt")) offenders.push(img.outerHTML.slice(0, 160));
		}
		return offenders;
	});
}

for (const { name, path } of PAGES) {
	test(`${name}: one h1, landmarks, labelled controls`, async ({ page }) => {
		await page.goto(path);
		await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(page.getByRole("banner").first()).toBeVisible();
		await expect(page.getByRole("main")).toHaveCount(1);
		await expect(page.getByRole("contentinfo").first()).toBeAttached();
		await expect(page.getByRole("navigation").first()).toBeAttached();
		await expect(page.getByRole("link", { name: "Skip to content" })).toBeAttached();
		expect(await page.locator("html").getAttribute("lang")).toBeTruthy();
		expect(await unlabelledElements(page)).toEqual([]);
	});
}
