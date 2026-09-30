import { describe, expect, it } from "vitest";

import type { Product } from "../types";
import { buildProductImageAlt } from "./imageAlt";
import { resolveGradeCondition } from "./itemCondition";
import {
	breadcrumbNode,
	faqPageNode,
	itemListNode,
	jsonLdGraph,
	localBusinessNode,
	organizationNode,
	pageSchemaIds,
	parseOpeningHours,
	productGroupNode,
	serializeJsonLd,
	siteGraphNodes,
	webPageNode,
	websiteNode,
	type StructuredDataStore,
} from "./structuredData";

const SITE = "https://shop.example.com";

const store: StructuredDataStore = {
	siteUrl: SITE,
	name: "Example Mobiles",
	logoUrl: "https://cdn.example.com/logo.png",
	telephone: "+92 300 0000000",
	sameAs: ["https://facebook.com/example", "not-a-url"],
	openingHours: "Mon-Sat 11:00 AM - 10:00 PM (PKT)",
	address: { street: "Shop 1, Main Road", locality: "Lahore", postalCode: "54000" },
	geo: { latitude: 31.57, longitude: 74.31 },
	moneybackDays: 7,
	currency: "PKR",
	country: "PK",
	language: "en-PK",
};

function product(overrides: Partial<Product> = {}): Product {
	return {
		id: "p1",
		slug: "iphone-15",
		name: "iPhone 15",
		brandSlug: "apple",
		brandName: "Apple",
		categorySlug: "mobiles",
		isFeatured: false,
		images: [
			{
				alt: "",
				blurDataURL: "",
				width: 800,
				height: 800,
				variants: { thumb: "t", card: "c", detail: "https://cdn.example.com/1.webp", full: "https://cdn.example.com/1-full.webp" },
			},
			{ alt: "", blurDataURL: "", width: 800, height: 800, variants: { thumb: "t", card: "c", detail: "https://cdn.example.com/2.webp", full: "" } },
		] as unknown as Product["images"],
		variants: [
			{ id: "v1", gradeSlug: "grade-a", priceRupees: 185000, quantity: 2, forceOutOfStock: false, attributes: { storage: "128", color: "black" } },
			{ id: "v2", gradeSlug: "grade-a", priceRupees: 199000, quantity: 1, forceOutOfStock: false, attributes: { storage: "256", color: "blue" } },
			{ id: "v3", gradeSlug: "brand-new", priceRupees: 250000, quantity: 0, forceOutOfStock: false, attributes: { storage: "256", color: "blue" } },
		],
		...overrides,
	};
}

describe("site nodes", () => {
	it("links Organization, LocalBusiness and WebSite by stable @id", () => {
		const [org, local, site] = siteGraphNodes(store);
		expect(org?.["@id"]).toBe(`${SITE}/#organization`);
		expect(local?.["@type"]).toBe("MobilePhoneStore");
		expect(local?.parentOrganization).toEqual({ "@id": `${SITE}/#organization` });
		expect(site?.["@id"]).toBe(`${SITE}/#website`);
		expect(site?.publisher).toEqual({ "@id": `${SITE}/#organization` });
	});

	it("keeps only http(s) sameAs links and adds an org return policy", () => {
		const org = organizationNode(store);
		expect(org.sameAs).toEqual(["https://facebook.com/example"]);
		expect(org.hasMerchantReturnPolicy).toMatchObject({ merchantReturnDays: 7, applicableCountry: "PK" });
	});

	it("omits LocalBusiness without a street address (never fabricates one)", () => {
		expect(localBusinessNode({ ...store, address: undefined })).toBeNull();
		expect(localBusinessNode({ ...store, address: { street: "  " } })).toBeNull();
	});

	it("omits unset optional fields instead of emitting empty values", () => {
		const local = localBusinessNode({ siteUrl: SITE, name: "Bare", address: { street: "1 Road" }, country: "PK" })!;
		expect(local).not.toHaveProperty("telephone");
		expect(local).not.toHaveProperty("geo");
		expect(local).not.toHaveProperty("openingHoursSpecification");
		expect(local.address).toEqual({ "@type": "PostalAddress", streetAddress: "1 Road", addressCountry: "PK" });
	});

	it("rejects out-of-range or null-island geo", () => {
		expect(localBusinessNode({ ...store, geo: { latitude: 0, longitude: 0 } })).not.toHaveProperty("geo");
		expect(localBusinessNode({ ...store, geo: { latitude: 120, longitude: 10 } })).not.toHaveProperty("geo");
	});

	it("WebSite SearchAction targets /?q={search_term_string}", () => {
		const site = websiteNode(store);
		expect(site.potentialAction).toMatchObject({
			"@type": "SearchAction",
			target: { "@type": "EntryPoint", urlTemplate: `${SITE}/?q={search_term_string}` },
			"query-input": "required name=search_term_string",
		});
	});
});

describe("parseOpeningHours", () => {
	it("parses ranges with AM/PM and ignores a zone note", () => {
		expect(parseOpeningHours("Mon-Sat 11:00 AM - 10:00 PM (PKT)")).toEqual([
			{ "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], opens: "11:00", closes: "22:00" },
		]);
	});

	it("parses multiple segments and bullet separators", () => {
		const specs = parseOpeningHours("Mon–Fri · 10am – 8pm, Sat 11am-6pm");
		expect(specs).toHaveLength(2);
		expect(specs?.[1]).toMatchObject({ dayOfWeek: ["Saturday"], opens: "11:00", closes: "18:00" });
	});

	it("returns null for unreadable text", () => {
		expect(parseOpeningHours("Open most days")).toBeNull();
		expect(parseOpeningHours("")).toBeNull();
	});
});

describe("page nodes", () => {
	it("WebPage references website, breadcrumb and main entity", () => {
		const url = `${SITE}/mobiles/iphone-15`;
		const page = webPageNode({ siteUrl: SITE, url, name: "iPhone 15", type: "ItemPage", hasBreadcrumb: true, mainEntityId: pageSchemaIds(url).product });
		expect(page).toMatchObject({
			"@type": "ItemPage",
			"@id": `${url}#webpage`,
			isPartOf: { "@id": `${SITE}/#website` },
			breadcrumb: { "@id": `${url}#breadcrumb` },
			mainEntity: { "@id": `${url}#product` },
		});
	});

	it("BreadcrumbList positions start at 1 and skip blank crumbs", () => {
		const crumbs = breadcrumbNode(`${SITE}/mobiles`, [
			{ name: "Mobiles", url: `${SITE}/mobiles` },
			{ name: " ", url: `${SITE}/x` },
			{ name: "Apple", url: `${SITE}/mobiles?brand=apple` },
		]);
		expect(crumbs?.itemListElement).toEqual([
			{ "@type": "ListItem", position: 1, name: "Mobiles", item: `${SITE}/mobiles` },
			{ "@type": "ListItem", position: 2, name: "Apple", item: `${SITE}/mobiles?brand=apple` },
		]);
		expect(breadcrumbNode(`${SITE}/x`, [])).toBeNull();
	});

	it("ItemList carries positions and count; empty → null", () => {
		const list = itemListNode(`${SITE}/mobiles`, [{ url: `${SITE}/mobiles/a`, name: "A" }]);
		expect(list).toMatchObject({ "@type": "ItemList", numberOfItems: 1, itemListElement: [{ position: 1, url: `${SITE}/mobiles/a` }] });
		expect(itemListNode(`${SITE}/mobiles`, [])).toBeNull();
	});

	it("FAQPage only with non-empty Q&A", () => {
		expect(faqPageNode(`${SITE}/a`, [{ question: " ", answer: "x" }])).toBeNull();
		expect(faqPageNode(`${SITE}/a`, [{ question: "Q?", answer: "A." }])?.mainEntity).toEqual([
			{ "@type": "Question", name: "Q?", acceptedAnswer: { "@type": "Answer", text: "A." } },
		]);
	});

	it("graph drops null nodes and serializer escapes markup", () => {
		const graph = jsonLdGraph([{ "@type": "Thing", name: "</script><b>" }, null, undefined, false]);
		expect((graph["@graph"] as unknown[]).length).toBe(1);
		const text = serializeJsonLd(graph);
		expect(text).not.toContain("</script>");
		expect(JSON.parse(text)["@graph"][0].name).toBe("</script><b>");
	});
});

describe("productGroupNode", () => {
	const canonicalUrl = `${SITE}/mobiles/iphone-15`;
	const base = {
		siteUrl: SITE,
		canonicalUrl,
		brandName: "Apple",
		categoryLabel: "Mobiles",
		description: "Apple iPhone 15 from Rs 185,000.",
		gradeLabels: { "grade-a": "Grade A", "brand-new": "Brand New" },
		attributes: [
			{ categorySlug: "mobiles", slug: "storage", label: "Storage", unit: "GB", options: [{ value: "128", label: "128" }], cardPosition: "title-chips" as const },
			{
				categorySlug: "mobiles",
				slug: "color",
				label: "Color",
				options: [
					{ value: "black", label: "Black" },
					{ value: "blue", label: "Blue" },
				],
				cardPosition: "title-chips" as const,
			},
		],
		currency: "PKR",
		country: "PK",
		priceValidUntil: "2026-12-31",
	};

	it("lists only in-stock variants with complete Offers", () => {
		const node = productGroupNode({
			...base,
			product: product(),
			merchant: { courierFlatFeeRupees: 300, freeDeliveryThresholdRupees: 190000, moneybackDays: 7, deliveryNote: "3 to 5 working days" },
		});
		expect(node["@type"]).toBe("ProductGroup");
		expect(node["@id"]).toBe(`${canonicalUrl}#product`);
		expect(node.productGroupID).toBe("p1");
		expect(node.variesBy).toEqual(["https://schema.org/color"]);
		const variants = node.hasVariant as Array<Record<string, unknown>>;
		expect(variants).toHaveLength(2);
		const first = variants[0]!;
		expect(first.url).toBe(`${canonicalUrl}?grade=grade-a&storage=128&color=black`);
		expect(first.color).toBe("Black");
		expect(first.additionalProperty).toEqual([{ "@type": "PropertyValue", name: "Storage", value: "128 GB" }]);
		expect(first.offers).toMatchObject({
			"@type": "Offer",
			price: 185000,
			priceCurrency: "PKR",
			priceValidUntil: "2026-12-31",
			availability: "https://schema.org/InStock",
			itemCondition: "https://schema.org/UsedCondition",
			seller: { "@id": `${SITE}/#organization` },
			shippingDetails: { shippingRate: { value: 300, currency: "PKR" }, shippingDestination: { addressCountry: "PK" } },
			hasMerchantReturnPolicy: { merchantReturnDays: 7 },
		});
		// Above the free-delivery threshold → free shipping.
		expect((variants[1]!.offers as Record<string, unknown>).shippingDetails).toMatchObject({ shippingRate: { value: 0 } });
		expect(node.offers).toMatchObject({ "@type": "AggregateOffer", lowPrice: 185000, highPrice: 199000, offerCount: 2 });
	});

	it("never emits ratings, reviews or identifiers we don't have", () => {
		const text = JSON.stringify(productGroupNode({ ...base, product: product() }));
		expect(text).not.toMatch(/aggregateRating|"review"|gtin|mpn/);
	});

	it("emits AggregateRating + Review only from real approved reviews", () => {
		const reviews = [{ rating: 5, title: "Great", body: "Works perfectly.", authorName: "Ayesha K.", datePublished: "2026-09-01T10:00:00.000Z" }];
		expect(productGroupNode({ ...base, product: product(), rating: { average: 0, count: 0 }, reviews })).not.toHaveProperty("aggregateRating");
		expect(productGroupNode({ ...base, product: product(), rating: null, reviews })).not.toHaveProperty("review");
		const node = productGroupNode({ ...base, product: product(), rating: { average: 4.5, count: 2 }, reviews });
		expect(node.aggregateRating).toEqual({ "@type": "AggregateRating", ratingValue: 4.5, reviewCount: 2, bestRating: 5, worstRating: 1 });
		expect(node.review).toEqual([
			{
				"@type": "Review",
				reviewRating: { "@type": "Rating", ratingValue: 5, bestRating: 5, worstRating: 1 },
				author: { "@type": "Person", name: "Ayesha K." },
				datePublished: "2026-09-01",
				name: "Great",
				reviewBody: "Works perfectly.",
			},
		]);
	});

	it("omits shipping / returns when unconfigured", () => {
		const node = productGroupNode({ ...base, product: product() });
		const offer = (node.hasVariant as Array<Record<string, unknown>>)[0]!.offers as Record<string, unknown>;
		expect(offer).not.toHaveProperty("shippingDetails");
		expect(offer).not.toHaveProperty("hasMerchantReturnPolicy");
	});

	it("falls back to OutOfStock variants when nothing is in stock", () => {
		const soldOut = product({ variants: product().variants.map((variant) => ({ ...variant, quantity: 0 })) });
		const node = productGroupNode({ ...base, product: soldOut });
		const variants = node.hasVariant as Array<Record<string, unknown>>;
		expect(variants).toHaveLength(3);
		expect(variants.every((variant) => (variant.offers as Record<string, unknown>).availability === "https://schema.org/OutOfStock")).toBe(true);
		expect((variants[2]!.offers as Record<string, unknown>).itemCondition).toBe("https://schema.org/NewCondition");
	});
});

describe("resolveGradeCondition", () => {
	it.each([
		["grade-a", "Grade A", "used"],
		["like-new", "Like New", "used"],
		["open-box", "Open Box", "used"],
		["refurbished", "Refurbished", "refurbished"],
		["brand-new", "Brand New", "new"],
		["box-pack", "Box Packed", "new"],
		["non-active", "Non Active", "new"],
		["sealed", "Sealed", "new"],
	])("%s → %s", (slug, label, expected) => {
		expect(resolveGradeCondition(slug, label)).toBe(expected);
	});
});

describe("buildProductImageAlt", () => {
	it("builds brand + model + attributes + grade + position", () => {
		expect(buildProductImageAlt({ brandName: "Apple", productName: "iPhone 15", gradeLabel: "Grade A", attributeLabels: ["256 GB", "Blue"], index: 1, total: 4 })).toBe(
			"Apple iPhone 15, 256 GB, Blue, Grade A condition (photo 2 of 4)",
		);
	});

	it("keeps a descriptive staff alt", () => {
		expect(buildProductImageAlt({ brandName: "Apple", productName: "iPhone 15", storedAlt: "Back of the phone showing camera bump" })).toBe(
			"Back of the phone showing camera bump",
		);
	});
});
