import { describe, expect, it } from "vitest";

import type { AttributeDescriptor, GradeDescriptor, Product } from "../types";
import { buildMerchantFeedRows, formatMerchantPrice, resolveGoogleProductCategory, serializeMerchantFeedCsv, serializeMerchantFeedXml } from "./merchantFeed";

const grades: GradeDescriptor[] = [
	{ categorySlug: "mobiles", slug: "grade-a", label: "Grade A", notes: "", color: "" },
	{ categorySlug: "mobiles", slug: "brand-new", label: "Brand New", notes: "", color: "" },
];

const attributes: AttributeDescriptor[] = [
	{ categorySlug: "mobiles", slug: "storage", label: "Storage", unit: "GB", options: [{ value: "256", label: "256" }], cardPosition: "title-chips" },
	{ categorySlug: "mobiles", slug: "color", label: "Color", options: [{ value: "blue", label: "Blue" }], cardPosition: "title-chips" },
];

function image(url: string) {
	return { alt: "", blurDataURL: "", width: 800, height: 800, variants: { thumb: url, card: url, detail: url, full: url } };
}

const product: Product = {
	id: "p1",
	slug: "iphone-15",
	name: "iPhone 15",
	brandSlug: "apple",
	brandName: "Apple",
	categorySlug: "mobiles",
	isFeatured: false,
	images: [image("https://cdn.example.com/1.webp"), image("https://cdn.example.com/2.webp")] as unknown as Product["images"],
	variants: [
		{ id: "v1", gradeSlug: "grade-a", priceRupees: 185000, quantity: 1, forceOutOfStock: false, attributes: { storage: "256", color: "blue" } },
		{ id: "v2", gradeSlug: "brand-new", priceRupees: 260000, quantity: 3, forceOutOfStock: false, attributes: { storage: "256", color: "blue" } },
		{ id: "v3", gradeSlug: "grade-a", priceRupees: 150000, quantity: 0, forceOutOfStock: false, attributes: {} },
		{ id: "v4", gradeSlug: "grade-a", priceRupees: 150000, quantity: 5, forceOutOfStock: true, attributes: {} },
	],
};

const input = {
	products: [product],
	grades,
	attributes,
	siteUrl: "https://shop.example.com/",
	storeName: "Example Mobiles",
	categories: [{ slug: "mobiles", label: "Mobiles" }],
	shipping: { courierFlatFeeRupees: 300, freeDeliveryThresholdRupees: 200000 },
	currency: "PKR",
	country: "PK",
};

describe("buildMerchantFeedRows", () => {
	const rows = buildMerchantFeedRows(input);

	it("emits one row per in-stock, priced variant", () => {
		expect(rows.map((row) => row.id)).toEqual(["p1_v1", "p1_v2"]);
	});

	it("fills every required attribute", () => {
		for (const row of rows) {
			expect(row.title.length).toBeGreaterThan(0);
			expect(row.title.length).toBeLessThanOrEqual(150);
			expect(row.description.length).toBeGreaterThan(0);
			expect(row.link).toMatch(/^https:\/\/shop\.example\.com\/mobiles\/iphone-15\?grade=/);
			expect(row.imageLink).toBe("https://cdn.example.com/1.webp");
			expect(row.availability).toBe("in_stock");
			expect(row.price).toMatch(/^\d+ PKR$/);
			expect(row.brand).toBe("Apple");
			expect(row.identifierExists).toBe(false);
			expect(row.itemGroupId).toBe("p1");
		}
	});

	it("maps grades to Google conditions consistently with JSON-LD", () => {
		expect(rows[0]!.condition).toBe("used");
		expect(rows[1]!.condition).toBe("new");
	});

	it("adds recommended attributes", () => {
		const [used, fresh] = rows;
		expect(used!.additionalImageLinks).toEqual(["https://cdn.example.com/2.webp"]);
		expect(used!.googleProductCategory).toBe("267");
		expect(used!.productType).toBe("Mobiles > Apple");
		expect(used!.color).toBe("Blue");
		expect(used!.productDetails).toContainEqual({ sectionName: "Specifications", attributeName: "Storage", attributeValue: "256 GB" });
		expect(used!.customLabel0).toBe("Grade A");
		expect(used!.shipping).toEqual({ country: "PK", price: "300 PKR" });
		expect(fresh!.shipping).toEqual({ country: "PK", price: "0 PKR" });
		expect(used!.title).toBe("Apple iPhone 15 256 GB Blue - Used (Grade A)");
		expect(fresh!.title).toBe("Apple iPhone 15 256 GB Blue (Brand New)");
	});

	it("adds sale_price only for a real discount", () => {
		const discounted = buildMerchantFeedRows({ ...input, resolveSalePrice: (_product, variant) => (variant.id === "v1" ? 180000 : 999999) });
		expect(discounted[0]!.salePrice).toBe("180000 PKR");
		expect(discounted[1]!.salePrice).toBeUndefined();
	});

	it("skips products without an image", () => {
		expect(buildMerchantFeedRows({ ...input, products: [{ ...product, images: [] }] })).toEqual([]);
	});
});

describe("serializers", () => {
	const rows = buildMerchantFeedRows(input);

	it("XML carries the Google namespace and escapes text", () => {
		const xml = serializeMerchantFeedXml([{ ...rows[0]!, title: 'A & B <"x">' }], { title: "Feed", link: "https://shop.example.com", description: "d" });
		expect(xml).toContain('xmlns:g="http://base.google.com/ns/1.0"');
		expect(xml).toContain("<title>A &amp; B &lt;&quot;x&quot;&gt;</title>");
		expect(xml).toContain("<g:identifier_exists>no</g:identifier_exists>");
		expect(xml).toContain("<g:additional_image_link>https://cdn.example.com/2.webp</g:additional_image_link>");
		expect(xml).toContain("<g:shipping>");
		expect(xml).not.toContain("<g:sale_price>");
	});

	it("CSV has a header row and quotes commas", () => {
		const csv = serializeMerchantFeedCsv(rows);
		const [header] = csv.split("\n");
		expect(header).toContain("identifier_exists");
		expect(csv).toContain("PK:::300 PKR");
	});
});

describe("helpers", () => {
	it("formats prices", () => {
		expect(formatMerchantPrice(185000, "PKR")).toBe("185000 PKR");
		expect(formatMerchantPrice(99.5, "USD")).toBe("99.50 USD");
	});

	it("maps only confident Google categories", () => {
		expect(resolveGoogleProductCategory({ slug: "mobiles", label: "Mobiles" })).toBe("267");
		expect(resolveGoogleProductCategory({ slug: "tablets", label: "Tablets" })).toBe("4745");
		expect(resolveGoogleProductCategory({ slug: "phone-accessories", label: "Accessories" })).toBe("264");
		expect(resolveGoogleProductCategory({ slug: "gadgets", label: "Gadgets" })).toBeUndefined();
		expect(resolveGoogleProductCategory({ slug: "gadgets", label: "Gadgets", googleProductCategory: "222" })).toBe("222");
	});
});

describe("title attributes", () => {
	it("keeps only attributes that distinguish variants (plus colour/storage)", () => {
		const bank: Product = {
			...product,
			id: "p2",
			brandName: "Nohon",
			name: "Nohon Power Bank",
			variants: [{ id: "v1", gradeSlug: "brand-new", priceRupees: 7000, quantity: 2, forceOutOfStock: false, attributes: { type: "powerbanks" } }],
		};
		const [row] = buildMerchantFeedRows({ ...input, products: [bank] });
		expect(row!.title).toBe("Nohon Power Bank (Brand New)");
		expect(row!.productDetails).toContainEqual({ sectionName: "Specifications", attributeName: "type", attributeValue: "powerbanks" });
	});
});
