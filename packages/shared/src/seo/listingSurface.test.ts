import { describe, expect, it } from "vitest";

import { buildIndexNowPayload, isValidIndexNowKey, submitIndexNow } from "./indexNow";
import {
	buildBrandSurfaceCopy,
	buildListingCanonicalPath,
	classifyListingSurface,
	fitMetaDescription,
	passesFacetSurfaceEligibility,
	withPageInDescription,
	withPageInTitle,
} from "./listingSurface";
import { openGraphLocale, storeCountryName } from "./seoLocale";
import { latestDate, serializeSitemapIndex, serializeSitemapUrlset } from "./sitemapXml";

describe("classifyListingSurface", () => {
	it.each([
		[{}, { kind: "category", page: 1 }],
		[{ page: "3" }, { kind: "category", page: 3 }],
		[{ brand: "Apple" }, { kind: "brand", brandSlug: "apple", page: 1 }],
		[
			{ grade: "grade-a", page: "2" },
			{ kind: "grade", gradeSlug: "grade-a", page: 2 },
		],
		[
			{ grade: "grade-a", brand: "apple" },
			{ kind: "brandGrade", brandSlug: "apple", gradeSlug: "grade-a", page: 1 },
		],
		[
			{ brand: "apple", utm_source: "fb" },
			{ kind: "brand", brandSlug: "apple", page: 1 },
		],
	])("%j is indexable", (params, expected) => {
		expect(classifyListingSurface(params, "mobiles")).toMatchObject({ categorySlug: "mobiles", ...expected });
	});

	it.each([[{ brand: "apple,samsung" }], [{ sort: "price-asc" }], [{ min: "1000" }], [{ q: "x" }], [{ page: "abc" }], [{ page: ["2", "3"] }], [{ "attr.storage": "256" }]])(
		"%j is filtered",
		(params) => {
			expect(classifyListingSurface(params, "mobiles").kind).toBe("filtered");
		},
	);

	it("builds canonical paths in fixed param order", () => {
		expect(buildListingCanonicalPath({ categorySlug: "mobiles", gradeSlug: "a", brandSlug: "apple", page: 2 })).toBe("/mobiles?brand=apple&grade=a&page=2");
		expect(buildListingCanonicalPath({ categorySlug: "mobiles", page: 1 })).toBe("/mobiles");
	});
});

describe("pagination copy", () => {
	it("keeps the store name last", () => {
		expect(withPageInTitle("Mobiles in Pakistan | Store", 2)).toBe("Mobiles in Pakistan — Page 2 | Store");
		expect(withPageInTitle("Mobiles", 1)).toBe("Mobiles");
		expect(withPageInDescription("Buy mobiles.", 3)).toBe("Page 3. Buy mobiles.");
	});
});

describe("facet surfaces", () => {
	it("eligibility requires 2 products and 3 in-stock variants", () => {
		expect(passesFacetSurfaceEligibility({ productCount: 2, inStockVariantCount: 3 })).toBe(true);
		expect(passesFacetSurfaceEligibility({ productCount: 1, inStockVariantCount: 9 })).toBe(false);
		expect(passesFacetSurfaceEligibility(null)).toBe(false);
	});

	it("brand copy fits SERP limits", () => {
		const copy = buildBrandSurfaceCopy({
			brandName: "Apple",
			categoryLabel: "Mobiles",
			storeName: "Example",
			stats: { productCount: 5, inStockVariantCount: 12, minPriceRupees: 50000, maxPriceRupees: 300000 },
			country: "PK",
		});
		expect(copy.title).toBe("Apple Mobiles Price in Pakistan | Example");
		expect(copy.description.length).toBeGreaterThanOrEqual(120);
		expect(copy.description.length).toBeLessThanOrEqual(161);
	});

	it("fitMetaDescription pads short copy with true sentences only up to 160", () => {
		const out = fitMetaDescription("Phones.", ["Graded condition, warranty and delivery across Pakistan.", "Compare prices by grade and configuration at Example Mobiles store."]);
		expect(out.startsWith("Phones. Graded")).toBe(true);
		expect(out.length).toBeLessThanOrEqual(160);
	});
});

describe("locale helpers", () => {
	it("derives OG locale and country name", () => {
		expect(openGraphLocale("en-PK")).toBe("en_PK");
		expect(openGraphLocale("en")).toBe("en");
		expect(storeCountryName("PK")).toBe("Pakistan");
	});
});

describe("sitemap XML", () => {
	it("serializes image entries and escapes", () => {
		const xml = serializeSitemapUrlset([{ loc: "https://s.example.com/a?b=1&c=2", lastModified: "2026-01-02T00:00:00.000Z", images: [{ loc: "https://cdn.example.com/1.webp" }] }]);
		expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
		expect(xml).toContain("<loc>https://s.example.com/a?b=1&amp;c=2</loc>");
		expect(xml).toContain("<lastmod>2026-01-02T00:00:00.000Z</lastmod>");
		expect(xml).toContain("<image:loc>https://cdn.example.com/1.webp</image:loc>");
	});

	it("omits invalid lastmod and the image namespace when unused", () => {
		const xml = serializeSitemapUrlset([{ loc: "https://s.example.com/", lastModified: "nope" }]);
		expect(xml).not.toContain("lastmod");
		expect(xml).not.toContain("xmlns:image");
	});

	it("serializes an index and finds the latest date", () => {
		expect(serializeSitemapIndex([{ loc: "https://s.example.com/sitemaps/static.xml" }])).toContain("<sitemapindex");
		expect(latestDate(["2025-01-01", undefined, new Date("2026-01-01"), "bad"])?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
	});
});

describe("IndexNow", () => {
	it("validates keys per spec", () => {
		expect(isValidIndexNowKey("abcd1234")).toBe(true);
		expect(isValidIndexNowKey("short")).toBe(false);
		expect(isValidIndexNowKey("has space1")).toBe(false);
	});

	it("builds a same-host, deduped payload", () => {
		const payload = buildIndexNowPayload("https://shop.example.com", "abcd1234", [
			"https://shop.example.com/a",
			"/a",
			"https://other.example.com/b",
			"https://shop.example.com/c#frag",
		]);
		expect(payload).toEqual({
			host: "shop.example.com",
			key: "abcd1234",
			keyLocation: "https://shop.example.com/indexnow-key.txt",
			urlList: ["https://shop.example.com/a", "https://shop.example.com/c"],
		});
		expect(buildIndexNowPayload("http://localhost:3000", "abcd1234", ["/a"])).toBeNull();
	});

	it("skips without a key and never throws", async () => {
		expect(await submitIndexNow("https://shop.example.com", ["/a"], { key: null })).toMatchObject({ skipped: "no-key" });
		const failing = (async () => {
			throw new Error("network down");
		}) as unknown as typeof fetch;
		expect(await submitIndexNow("https://shop.example.com", ["/a"], { key: "abcd1234", fetchImpl: failing })).toMatchObject({ submitted: 0, error: "network down" });
		const ok = (async () => new Response(null, { status: 202 })) as unknown as typeof fetch;
		expect(await submitIndexNow("https://shop.example.com", ["/a"], { key: "abcd1234", fetchImpl: ok })).toEqual({ submitted: 1, status: 202 });
	});
});

describe("productDisplayName / product titles", () => {
	it("does not double the brand", async () => {
		const { productDisplayName } = await import("./productName");
		expect(productDisplayName("Google", "Google Pixel 9")).toBe("Google Pixel 9");
		expect(productDisplayName("Apple", "iPhone 15")).toBe("Apple iPhone 15");
		expect(productDisplayName("", "iPhone 15")).toBe("iPhone 15");
	});

	it("picks the first title candidate that fits 60 chars without truncation", async () => {
		const { buildProductSeoTitle } = await import("./productSeoFacts");
		const facts = {
			baseTitle: "Google Pixel 9",
			brandName: "Google",
			productName: "Google Pixel 9",
			categoryLabel: "Mobiles",
			storeName: "Ibrahim Mobile Store",
			minPriceRupees: 150000,
			maxPriceRupees: 155000,
			priceLead: "from Rs 150,000",
			gradeList: "Genuine used & Open box & Shade / condition",
			gradesInStock: ["Genuine used", "Open box", "Shade / condition"],
			topAttributesSummary: "",
			inStockVariantCount: 6,
			totalVariantCount: 6,
		};
		const title = buildProductSeoTitle(facts);
		expect(title.length).toBeLessThanOrEqual(60);
		expect(title.endsWith("| Ibrahim Mobile Store")).toBe(true);
		expect(title).not.toContain("…");
	});
});
