import { describe, expect, it } from "vitest";

import {
	countFeedItems,
	evaluateSeoHealth,
	isWeakImageAlt,
	robotsBlocksEverything,
	summarizeSeoHealth,
	topSeoHealthIssues,
	type SeoHealthCheck,
	type SeoHealthInput,
	type SeoHealthProductRow,
} from "./seoHealth";

const SITE = "https://shop.example.com";
const KEY = "0f5c1a52-8f4e-4c55-9a55-6b2d2d0f7c11";

function product(overrides: Partial<SeoHealthProductRow> = {}): SeoHealthProductRow {
	return {
		id: "p1",
		name: "Galaxy S23 Ultra 256GB",
		brandName: "Samsung",
		slug: "galaxy-s23-ultra-256gb",
		categorySlug: "mobiles",
		seoTitle: "Samsung Galaxy S23 Ultra 256GB | Shop",
		seoDescription: "Samsung Galaxy S23 Ultra 256GB, PTA approved, Grade A with warranty.",
		imageAlts: ["Front view", "Back view"],
		hero: { width: 1600, height: 1600 },
		...overrides,
	};
}

/** A fully healthy snapshot — every check should pass. */
function healthyInput(): SeoHealthInput {
	return {
		checkedAt: "2026-09-30T12:00:00.000Z",
		siteUrl: SITE,
		siteUrlSource: "settings",
		store: {
			siteName: "Example Mobiles",
			supportPhone: "+92 300 0000000",
			whatsappNumber: "",
			storeAddressLine1: "Shop 42, Hall Road",
			storeAddressLine2: "",
			storeHours: "Mon–Sat 11–9",
			brandLogoLight: "https://cdn.example.com/logo.png",
			brandLogoDark: "",
			socialFacebook: "https://facebook.com/example",
			socialInstagram: "",
			socialTiktok: "",
			socialYoutube: "",
			socialGoogleMaps: "https://maps.app.goo.gl/abc",
			googleBusinessProfileUrl: "https://g.page/r/abc",
		},
		policies: { privacy: true, returns: true, shipping: true, terms: true },
		seo: {
			googleSiteVerification: "google-token",
			bingSiteVerification: "bing-token",
			robotsDisallow: ["/admin", "/account"],
			titleTemplate: "{title} | {storeName}",
			defaultDescription: "Used and new phones with warranty.",
			ogImageDefault: { url: "https://cdn.example.com/og.png", width: 1200, height: 630 },
			city: "Lahore",
			region: "Punjab",
			postalCode: "54000",
			geo: { latitude: 31.5, longitude: 74.3 },
			businessType: "MobilePhoneStore",
		},
		env: { indexNowKey: KEY, merchantFeedTokenSet: true, revalidateSecretSet: true, cronSecretSet: true },
		probes: {
			robots: { status: 200, body: "User-agent: *\nAllow: /\nDisallow: /admin\n" },
			sitemap: { status: 200, body: '<?xml version="1.0"?><sitemapindex></sitemapindex>' },
			llms: { status: 200 },
			indexNowKey: { status: 200, body: `${KEY}\n` },
			merchantFeed: { status: 200, itemCount: 12 },
			policyPages: { privacy: { status: 200 }, returns: { status: 200 }, shipping: { status: 200 } },
		},
		categories: [{ id: "c1", slug: "mobiles", label: "Mobiles", summary: "Phones.", bulletCount: 4, faqCount: 5, seoTitle: "Mobiles", seoDescription: "All phones" }],
		products: [
			product(),
			product({ id: "p2", name: "iPhone 15 Pro 128GB", brandName: "Apple", slug: "iphone-15-pro", seoTitle: "Apple iPhone 15 Pro", seoDescription: "Apple iPhone 15 Pro 128GB." }),
		],
		intentSurfaces: {
			total: 4,
			indexable: 3,
			samples: [{ categorySlug: "mobiles", brandSlug: "apple", gradeSlug: "b", productCount: 1, inStockVariantCount: 1 }],
			lastCheckedAt: "2026-09-30T02:00:00.000Z",
			minInStockVariants: 3,
			minProducts: 2,
		},
		cronHeartbeats: null,
	};
}

function check(input: SeoHealthInput, id: string): SeoHealthCheck {
	const found = evaluateSeoHealth(input).checks.find((row) => row.id === id);
	if (!found) throw new Error(`missing check ${id}`);
	return found;
}

describe("evaluateSeoHealth", () => {
	it("passes every check on a healthy snapshot", () => {
		const report = evaluateSeoHealth(healthyInput());
		const failing = report.checks.filter((row) => row.status !== "ok").map((row) => `${row.id}: ${row.summary}`);
		expect(failing).toEqual([]);
		expect(report.summary.worstStatus).toBe("ok");
		expect(report.summary.score).toBe(100);
	});

	it("gives every check a why, steps and at least one link", () => {
		for (const row of evaluateSeoHealth(healthyInput()).checks) {
			expect(row.whyItMatters.length).toBeGreaterThan(10);
			expect(row.steps.length).toBeGreaterThan(0);
			expect(row.links.length).toBeGreaterThan(0);
		}
	});

	it("uses unique ids", () => {
		const ids = evaluateSeoHealth(healthyInput()).checks.map((row) => row.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	describe("site-url", () => {
		it("errors on the local fallback", () => {
			expect(check({ ...healthyInput(), siteUrl: "http://localhost:3000", siteUrlSource: "fallback" }, "site-url").status).toBe("error");
		});
		it("errors on http", () => {
			expect(check({ ...healthyInput(), siteUrl: "http://shop.example.com" }, "site-url").status).toBe("error");
		});
		it("errors on a configured localhost URL", () => {
			expect(check({ ...healthyInput(), siteUrl: "https://localhost:3000", siteUrlSource: "env" }, "site-url").status).toBe("error");
		});
		it("warns when the URL has a path", () => {
			expect(check({ ...healthyInput(), siteUrl: "https://shop.example.com/store" }, "site-url").status).toBe("warning");
		});
	});

	it("warns when verification tokens are missing", () => {
		const input = healthyInput();
		input.seo.googleSiteVerification = " ";
		input.seo.bingSiteVerification = "";
		expect(check(input, "search-console").status).toBe("warning");
		expect(check(input, "bing-webmaster").status).toBe("warning");
	});

	describe("storefront-reachable", () => {
		it("warns when probes were skipped", () => {
			const input = healthyInput();
			input.probes = { skippedReason: "no storefront URL" };
			const row = check(input, "storefront-reachable");
			expect(row.status).toBe("warning");
			expect(row.summary).toContain("no storefront URL");
		});
		it("errors when the sitemap fails", () => {
			const input = healthyInput();
			input.probes.sitemap = { status: 500 };
			expect(check(input, "storefront-reachable").status).toBe("error");
		});
		it("errors when a probe could not connect", () => {
			const input = healthyInput();
			input.probes.robots = { status: null, error: "timeout" };
			expect(check(input, "storefront-reachable").summary).toContain("timeout");
		});
		it("errors when the sitemap isn't XML", () => {
			const input = healthyInput();
			input.probes.sitemap = { status: 200, body: "<html>Not a sitemap</html>" };
			expect(check(input, "storefront-reachable").status).toBe("error");
		});
	});

	describe("robots-not-blocking", () => {
		it("errors when the admin disallows /", () => {
			const input = healthyInput();
			input.seo.robotsDisallow = ["/admin", "/"];
			expect(check(input, "robots-not-blocking").status).toBe("error");
		});
		it("errors when the live robots.txt blocks everything", () => {
			const input = healthyInput();
			input.probes.robots = { status: 200, body: "User-agent: *\nDisallow: /\n" };
			expect(check(input, "robots-not-blocking").status).toBe("error");
		});
		it("warns when robots.txt can't be read", () => {
			const input = healthyInput();
			input.probes.robots = { status: 404 };
			expect(check(input, "robots-not-blocking").status).toBe("warning");
		});
	});

	describe("indexnow", () => {
		it("warns without a key", () => {
			const input = healthyInput();
			input.env.indexNowKey = null;
			expect(check(input, "indexnow").status).toBe("warning");
		});
		it("errors on an invalid key", () => {
			const input = healthyInput();
			input.env.indexNowKey = null;
			input.env.indexNowKeyInvalid = true;
			expect(check(input, "indexnow").status).toBe("error");
		});
		it("errors when the storefront key file 404s", () => {
			const input = healthyInput();
			input.probes.indexNowKey = { status: 404 };
			expect(check(input, "indexnow").status).toBe("error");
		});
		it("errors when the key file doesn't match", () => {
			const input = healthyInput();
			input.probes.indexNowKey = { status: 200, body: "other-key-123" };
			expect(check(input, "indexnow").status).toBe("error");
		});
	});

	describe("merchant feed", () => {
		it("warns when the feed is public", () => {
			const input = healthyInput();
			input.env.merchantFeedTokenSet = false;
			expect(check(input, "merchant-feed-token").status).toBe("warning");
		});
		it("errors on an empty feed", () => {
			const input = healthyInput();
			input.probes.merchantFeed = { status: 200, itemCount: 0 };
			expect(check(input, "merchant-feed").status).toBe("error");
		});
		it("errors on a token mismatch", () => {
			const input = healthyInput();
			input.probes.merchantFeed = { status: 401 };
			expect(check(input, "merchant-feed").summary).toContain("401");
		});
		it("reports the item count", () => {
			expect(check(healthyInput(), "merchant-feed").count).toBe(12);
		});
	});

	describe("business-nap", () => {
		it("errors without a street address", () => {
			const input = healthyInput();
			input.store.storeAddressLine1 = "";
			expect(check(input, "business-nap").status).toBe("error");
		});
		it("warns when only the map pin and city are missing", () => {
			const input = healthyInput();
			input.seo.geo = null;
			input.seo.city = "";
			const row = check(input, "business-nap");
			expect(row.status).toBe("warning");
			expect(row.summary).toContain("city");
			expect(row.summary).toContain("map pin");
		});
		it("accepts WhatsApp as the phone", () => {
			const input = healthyInput();
			input.store.supportPhone = "";
			input.store.whatsappNumber = "+92 300 1111111";
			expect(check(input, "business-nap").status).toBe("ok");
		});
	});

	it("warns without a Google Business Profile link", () => {
		const input = healthyInput();
		input.store.googleBusinessProfileUrl = "";
		const row = check(input, "google-business-profile");
		expect(row.status).toBe("warning");
		expect(row.links.some((link) => link.href === "https://business.google.com")).toBe(true);
	});

	it("warns without social profiles or a logo", () => {
		const input = healthyInput();
		input.store.socialFacebook = "";
		input.store.brandLogoLight = "";
		expect(check(input, "social-profiles").status).toBe("warning");
		expect(check(input, "brand-logo").status).toBe("warning");
	});

	describe("og-image", () => {
		it("warns when missing", () => {
			const input = healthyInput();
			input.seo.ogImageDefault = null;
			expect(check(input, "og-image").status).toBe("warning");
		});
		it("warns when too small", () => {
			const input = healthyInput();
			input.seo.ogImageDefault = { url: "https://cdn/x.png", width: 600, height: 315 };
			expect(check(input, "og-image").summary).toContain("600×315");
		});
		it("passes when dimensions are unknown", () => {
			const input = healthyInput();
			input.seo.ogImageDefault = { url: "https://cdn/x.png" };
			expect(check(input, "og-image").status).toBe("ok");
		});
	});

	it("lists categories missing intro, FAQs and SEO copy with admin links", () => {
		const input = healthyInput();
		input.categories = [
			{ id: "c1", slug: "mobiles", label: "Mobiles", summary: "", bulletCount: 0, faqCount: 0 },
			{ id: "c2", slug: "tablets", label: "Tablets", summary: "Tabs", bulletCount: 3, faqCount: 2, seoTitle: "T", seoDescription: "D" },
		];
		const intro = check(input, "category-intro");
		expect(intro.status).toBe("warning");
		expect(intro.count).toBe(1);
		expect(intro.sampleItems?.[0]).toEqual({ label: "Mobiles", href: "/categories?category=mobiles&drawer=category&item=c1" });
		expect(check(input, "category-faqs").count).toBe(1);
		expect(check(input, "category-seo-meta").count).toBe(1);
	});

	it("warns (not crashes) when catalog data failed to load", () => {
		const input = healthyInput();
		input.products = null;
		input.categories = null;
		expect(check(input, "product-images").status).toBe("warning");
		expect(check(input, "category-faqs").status).toBe("warning");
	});

	describe("product content", () => {
		it("errors on products without photos", () => {
			const input = healthyInput();
			input.products = [product({ imageAlts: [], hero: undefined })];
			const row = check(input, "product-images");
			expect(row.status).toBe("error");
			expect(row.sampleItems?.[0].href).toBe("/products?product=p1&panel=details");
		});
		it("flags small hero photos but ignores unknown dimensions", () => {
			const input = healthyInput();
			input.products = [product({ hero: { width: 640, height: 480 } }), product({ id: "p2", hero: undefined })];
			const row = check(input, "product-image-size");
			expect(row.status).toBe("warning");
			expect(row.count).toBe(1);
		});
		it("flags empty and filename alt text", () => {
			const input = healthyInput();
			input.products = [product({ imageAlts: ["", "IMG_1234.jpg", "Front"] })];
			const row = check(input, "product-image-alt");
			expect(row.status).toBe("warning");
			expect(row.summary).toContain("2 photos");
		});
		it("flags missing stored descriptions", () => {
			const input = healthyInput();
			input.products = [product({ seoDescription: "" })];
			expect(check(input, "product-seo-description").status).toBe("warning");
		});
		it("flags very short titles using brand + name when no SEO title is stored", () => {
			const input = healthyInput();
			input.products = [product({ name: "A52", brandName: "Samsung", seoTitle: undefined })];
			expect(check(input, "product-short-titles").status).toBe("warning");
			input.products = [product({ name: "Galaxy A52 128GB", brandName: "Samsung", seoTitle: undefined })];
			expect(check(input, "product-short-titles").status).toBe("ok");
		});
		it("groups duplicate titles and descriptions case-insensitively", () => {
			const input = healthyInput();
			input.products = [
				product({ id: "a", seoTitle: "Galaxy S23", seoDescription: "Same" }),
				product({ id: "b", seoTitle: "galaxy  s23 ", seoDescription: "same" }),
				product({ id: "c", seoTitle: "Other", seoDescription: "Unique" }),
			];
			const titles = check(input, "duplicate-titles");
			expect(titles.status).toBe("warning");
			expect(titles.count).toBe(1);
			expect(titles.summary).toContain("2 products");
			expect(check(input, "duplicate-descriptions").count).toBe(1);
		});
		it("flags noindex and foreign canonicals, not self canonicals as foreign", () => {
			const input = healthyInput();
			input.products = [
				product({ id: "a", noindex: true }),
				product({ id: "b", canonicalUrl: "https://other.example.com/x" }),
				product({ id: "c", canonicalUrl: `${SITE}/mobiles/galaxy-s23-ultra-256gb` }),
			];
			const row = check(input, "products-noindex");
			expect(row.status).toBe("warning");
			expect(row.count).toBe(3);
			expect(row.summary).toContain("1 pointing to another page");
			expect(row.sampleItems?.[0].href).toBe("/products?product=a&panel=seo");
		});
	});

	describe("intent-surfaces", () => {
		it("warns when nothing is indexable", () => {
			const input = healthyInput();
			input.intentSurfaces = { ...input.intentSurfaces!, indexable: 0 };
			expect(check(input, "intent-surfaces").status).toBe("warning");
		});
		it("warns when never computed for a non-empty catalog", () => {
			const input = healthyInput();
			input.intentSurfaces = { ...input.intentSurfaces!, total: 0, indexable: 0, samples: [] };
			expect(check(input, "intent-surfaces").status).toBe("warning");
		});
		it("is ok with some below the threshold", () => {
			const row = check(healthyInput(), "intent-surfaces");
			expect(row.status).toBe("ok");
			expect(row.count).toBe(1);
		});
	});

	describe("policy-pages", () => {
		it("errors when a required policy is empty", () => {
			const input = healthyInput();
			input.policies.returns = false;
			expect(check(input, "policy-pages").status).toBe("error");
		});
		it("warns when a policy page doesn't load", () => {
			const input = healthyInput();
			input.probes.policyPages = { privacy: { status: 404 } };
			expect(check(input, "policy-pages").status).toBe("warning");
		});
		it("passes without policy probes", () => {
			const input = healthyInput();
			input.probes.policyPages = undefined;
			expect(check(input, "policy-pages").status).toBe("ok");
		});
	});

	it("warns when llms.txt fails", () => {
		const input = healthyInput();
		input.probes.llms = { status: 503 };
		expect(check(input, "llms-txt").status).toBe("warning");
	});

	it("warns when REVALIDATE_SECRET is missing", () => {
		const input = healthyInput();
		input.env.revalidateSecretSet = false;
		expect(check(input, "revalidate").status).toBe("warning");
	});

	describe("cron", () => {
		it("is a manual ok without heartbeats and with fresh stats", () => {
			const row = check(healthyInput(), "cron");
			expect(row.status).toBe("ok");
			expect(row.manual).toBe(true);
		});
		it("warns when reconcile stats are stale", () => {
			const input = healthyInput();
			input.intentSurfaces = { ...input.intentSurfaces!, lastCheckedAt: "2026-09-25T00:00:00.000Z" };
			expect(check(input, "cron").status).toBe("warning");
		});
		it("uses heartbeats when available", () => {
			const input = healthyInput();
			input.cronHeartbeats = [
				{ job: "seo-reconcile", lastRunAt: "2026-09-30T01:00:00.000Z", ok: true },
				{ job: "expire-orders", lastRunAt: "2026-09-30T11:00:00.000Z", ok: false },
			];
			const row = check(input, "cron");
			expect(row.status).toBe("warning");
			expect(row.summary).toContain("expire-orders");
		});
	});
});

describe("helpers", () => {
	it("summarizes counts, worst status and score", () => {
		expect(summarizeSeoHealth([{ status: "ok" }, { status: "warning" }, { status: "error" }, { status: "ok" }])).toEqual({
			ok: 2,
			warning: 1,
			error: 1,
			total: 4,
			worstStatus: "error",
			score: 63,
		});
		expect(summarizeSeoHealth([]).score).toBe(100);
	});

	it("orders top issues errors first", () => {
		const input = healthyInput();
		input.seo.bingSiteVerification = "";
		input.products = [product({ imageAlts: [] })];
		const top = topSeoHealthIssues(evaluateSeoHealth(input), 2);
		expect(top.map((row) => row.status)).toEqual(["error", "warning"]);
	});

	it("detects robots groups that block everything", () => {
		expect(robotsBlocksEverything("User-agent: *\nDisallow: /")).toBe(true);
		expect(robotsBlocksEverything("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\nDisallow: /admin")).toBe(false);
		expect(robotsBlocksEverything("User-agent: Googlebot\nUser-agent: *\nDisallow: / # staging")).toBe(true);
		expect(robotsBlocksEverything("User-agent: *\nDisallow:")).toBe(false);
	});

	it("detects weak alt text", () => {
		expect(isWeakImageAlt("")).toBe(true);
		expect(isWeakImageAlt("photo.jpeg")).toBe(true);
		expect(isWeakImageAlt("DSC_0042")).toBe(true);
		expect(isWeakImageAlt("Front view, Grade A")).toBe(false);
	});

	it("counts feed items", () => {
		expect(countFeedItems("<rss><channel><item><g:id>1</g:id></item><item>\n</item></channel></rss>")).toBe(2);
		expect(countFeedItems("<rss></rss>")).toBe(0);
	});
});
