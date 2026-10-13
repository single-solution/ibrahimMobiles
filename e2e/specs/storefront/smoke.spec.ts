/**
 * Storefront smoke: routing, SSR listing, filters, PDP, variant URL sync,
 * 404s, robots/sitemap and structured data. Runs on desktop + Pixel 7.
 */

import { BRANDS, CATEGORIES, PRODUCTS, STORE } from "../../seed";
import { expect, test, visible } from "../../support/fixtures";

const phones = CATEGORIES.phones;
const pdp = PRODUCTS.iphone15Pro;

/** Product-card headings ("Apple iPhone 15 Pro") in the listing grid. */
function cardHeadings(page: import("@playwright/test").Page) {
	return page.getByRole("main").getByRole("link").filter({ has: page.getByRole("heading", { level: 3 }) });
}

test.describe("storefront smoke", () => {
	test("home redirects to the first active category", async ({ page }) => {
		const response = await page.goto("/");
		expect(response?.ok()).toBe(true);
		await expect(page).toHaveURL(new RegExp(`/${phones.slug}$`));
		await expect(page.getByRole("heading", { level: 1, name: phones.label })).toBeVisible();
	});

	test("category listing is server-rendered with every active product", async ({ page, request }) => {
		// SSR: the raw HTML (no JS) already carries the product cards.
		const html = await (await request.get(`/${phones.slug}`)).text();
		for (const product of [PRODUCTS.iphone15Pro, PRODUCTS.galaxyS24, PRODUCTS.pixel8]) {
			expect(html).toContain(product.name);
		}

		await page.goto(`/${phones.slug}`);
		const phoneCount = Object.values(PRODUCTS).filter((product) => product.categorySlug === phones.slug).length;
		await expect(cardHeadings(page)).toHaveCount(phoneCount);
		await expect(cardHeadings(page).filter({ hasText: PRODUCTS.iphone12Mini.name })).toContainText("Sold out");
	});

	test("filtered URLs render filtered HTML (crawler path)", async ({ page }) => {
		await page.goto(`/${phones.slug}?brand=${BRANDS.samsung.slug}`);
		await expect(cardHeadings(page)).toHaveCount(2);
		await expect(cardHeadings(page).filter({ hasNotText: BRANDS.samsung.name })).toHaveCount(0);
	});

	test("brand filter changes the results", async ({ page, isMobile }) => {
		await page.goto(`/${phones.slug}`);
		await expect(cardHeadings(page)).toHaveCount(6);

		if (isMobile) {
			await page.getByRole("button", { name: "Filters", exact: true }).click();
			const sheet = page.getByRole("dialog", { name: "Filter & sort" });
			await sheet.getByRole("button", { name: new RegExp(`^${BRANDS.google.name}`) }).click();
			await sheet.getByRole("button", { name: /^(Show results|Apply)$/ }).first().click();
		} else {
			await page.getByRole("button", { name: "Brand", exact: true }).click();
			await page.getByRole("button", { name: new RegExp(`^${BRANDS.google.name} \\d+$`) }).click();
		}

		await expect(page).toHaveURL(new RegExp(`brand=${BRANDS.google.slug}`));
		await expect(cardHeadings(page)).toHaveCount(1);
		await expect(cardHeadings(page).first()).toContainText(PRODUCTS.pixel8.name);
	});

	test("PDP renders gallery, price and variant selector", async ({ page }) => {
		await page.goto(`/${phones.slug}/${pdp.slug}?grade=brand-new&storage=128gb`);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Apple ${pdp.name}`);
		// Gallery: hero + thumbnails.
		await expect(page.getByRole("button", { name: `Open zoomed view of ${pdp.name}` })).toBeVisible();
		await expect(page.getByRole("button", { name: /^Show image \d+$/ })).toHaveCount(2);
		// Selector.
		await expect(page.getByRole("tablist", { name: "Grade" }).getByRole("tab")).toHaveCount(2);
		await expect(page.getByRole("tablist", { name: "Storage" }).getByRole("tab", { name: "128 gb" })).toHaveAttribute("aria-selected", "true");
		await expect(page.getByRole("main").getByText("Rs 300,000").locator("visible=true").first()).toBeVisible();
		await expect(visible(page, "button", "Add to cart")).toBeEnabled();
	});

	test("variant selection updates the URL and the price", async ({ page }) => {
		await page.goto(`/${phones.slug}/${pdp.slug}?grade=brand-new&storage=128gb`);
		await page.getByRole("tablist", { name: "Storage" }).getByRole("tab", { name: "256 gb" }).click();
		await expect(page).toHaveURL(/storage=256gb/);
		await expect(page).toHaveURL(/grade=brand-new/);
		await expect(page.getByRole("main").getByText("Rs 340,000").locator("visible=true").first()).toBeVisible();

		await page.getByRole("tablist", { name: "Grade" }).getByRole("tab", { name: "Like new" }).click();
		await expect(page).toHaveURL(/grade=like-new/);
		await expect(page).toHaveURL(/storage=128gb/);
		await expect(page.getByRole("main").getByText("Rs 250,000").locator("visible=true").first()).toBeVisible();

		// The shared URL restores the same selection.
		await page.reload();
		await expect(page.getByRole("tablist", { name: "Grade" }).getByRole("tab", { name: "Like new" })).toHaveAttribute("aria-selected", "true");
	});

	test("sold-out product cannot be added to the cart", async ({ page }) => {
		await page.goto(`/${phones.slug}/${PRODUCTS.iphone12Mini.slug}?grade=like-new&storage=128gb`);
		await expect(page.getByText("Sold out").locator("visible=true").first()).toBeVisible();
		await expect(page.getByRole("button", { name: "Add to cart" }).locator("visible=true")).toHaveCount(0);
	});

	test("unknown product and category return 404", async ({ page }) => {
		const product = await page.goto(`/${phones.slug}/no-such-phone`);
		expect(product?.status()).toBe(404);
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

		const category = await page.goto("/no-such-category");
		expect(category?.status()).toBe(404);
	});

	test("robots.txt and sitemap.xml respond", async ({ request, baseURL }) => {
		const robots = await request.get("/robots.txt");
		expect(robots.ok()).toBe(true);
		const robotsText = await robots.text();
		expect(robotsText).toMatch(/User-Agent: \*/i);
		expect(robotsText).toContain("Disallow: /checkout");
		expect(robotsText).toContain(`Sitemap: ${baseURL}/sitemap.xml`);

		const index = await request.get("/sitemap.xml");
		expect(index.ok()).toBe(true);
		expect(index.headers()["content-type"]).toContain("xml");
		const indexXml = await index.text();
		expect(indexXml).toContain("<sitemapindex");
		const productSitemapUrl = /<loc>([^<]*products-1\.xml)<\/loc>/.exec(indexXml)?.[1];
		expect(productSitemapUrl, "product sitemap listed in the index").toBeTruthy();

		const products = await request.get(new URL(productSitemapUrl!).pathname);
		expect(products.ok()).toBe(true);
		expect(await products.text()).toContain(`/${phones.slug}/${pdp.slug}`);
	});

	test("PDP JSON-LD is present and parseable", async ({ page }) => {
		await page.goto(`/${phones.slug}/${pdp.slug}`);
		const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
		expect(blocks.length).toBeGreaterThan(0);
		const nodes = blocks.flatMap((raw) => {
			const parsed = JSON.parse(raw) as Record<string, unknown>;
			return Array.isArray(parsed["@graph"]) ? (parsed["@graph"] as Record<string, unknown>[]) : [parsed];
		});
		const types = nodes.flatMap((node) => [node["@type"]].flat()).map(String);
		expect(types).toEqual(expect.arrayContaining(["BreadcrumbList"]));
		expect(types.some((type) => type === "ProductGroup" || type === "Product")).toBe(true);
		const productNode = nodes.find((node) => node["@type"] === "ProductGroup" || node["@type"] === "Product")!;
		expect(String(productNode.name)).toContain(pdp.name);
		expect(JSON.stringify(productNode)).toContain('"priceCurrency":"PKR"');
	});

	test("page title carries the store name", async ({ page }) => {
		await page.goto(`/${phones.slug}`);
		await expect(page).toHaveTitle(new RegExp(STORE.siteName));
	});
});
