/**
 * Merchant feed rows — one entry per in-stock variant for Google Merchant
 * Center / Meta / TikTok catalogs (Google product data specification).
 *
 * Required: id, title, description, link, image_link, availability, price,
 * condition, brand, identifier_exists (no GTIN/MPN data in this catalog).
 * Recommended/used: additional_image_link, item_group_id, product_type,
 * google_product_category (only for confidently-mapped categories), color,
 * product_detail (other variant attributes), shipping (from store delivery
 * settings), custom_label_0 (grade). `sale_price` is supported when the
 * caller can resolve an on-page discounted price.
 */

import { isVariantInStock } from "../catalog/variantAvailability";
import { STORE_COUNTRY, STORE_CURRENCY } from "../storeLocale";
import type { AttributeDescriptor, GradeDescriptor, Product, Variant } from "../types";
import { conditionAdjective, resolveGradeCondition, type ItemCondition } from "./itemCondition";
import { productDisplayName } from "./productName";

export type MerchantFeedAvailability = "in_stock" | "out_of_stock";
export type MerchantFeedCondition = ItemCondition;

export interface MerchantFeedProductDetail {
	sectionName: string;
	attributeName: string;
	attributeValue: string;
}

export interface MerchantFeedShipping {
	country: string;
	/** Google price format, e.g. `250 PKR`. */
	price: string;
}

export interface MerchantFeedRow {
	/** Stable variant id (`productId_variantId`), ≤ 50 chars. */
	id: string;
	itemGroupId: string;
	title: string;
	description: string;
	link: string;
	imageLink: string;
	additionalImageLinks: string[];
	availability: MerchantFeedAvailability;
	/** Google/Meta price format, e.g. `185000 PKR`. */
	price: string;
	salePrice?: string;
	brand: string;
	condition: MerchantFeedCondition;
	identifierExists: boolean;
	gtin?: string;
	mpn?: string;
	googleProductCategory?: string;
	productType: string;
	color?: string;
	productDetails: MerchantFeedProductDetail[];
	shipping?: MerchantFeedShipping;
	/** Grade label — lets campaigns split by condition tier. */
	customLabel0?: string;
}

export interface MerchantFeedCategoryRef {
	slug: string;
	label: string;
	/** Explicit Google taxonomy id/path; wins over the keyword mapping. */
	googleProductCategory?: string;
}

export interface MerchantFeedShippingPolicy {
	courierFlatFeeRupees?: number;
	freeDeliveryThresholdRupees?: number;
}

export interface MerchantFeedBuildInput {
	products: Product[];
	grades: GradeDescriptor[];
	attributes: AttributeDescriptor[];
	siteUrl: string;
	storeName: string;
	categories?: MerchantFeedCategoryRef[];
	shipping?: MerchantFeedShippingPolicy;
	currency?: string;
	country?: string;
	/** On-page discounted unit price for a variant, or null. Only return a value the PDP actually shows. */
	resolveSalePrice?: (product: Product, variant: Variant) => number | null;
}

const TITLE_MAX = 150;
const DESCRIPTION_MAX = 5000;
const ADDITIONAL_IMAGES_MAX = 10;
const ID_MAX = 50;

/** XML 1.0 forbids C0 control chars other than tab / LF / CR — one stray byte in a description breaks the whole feed. */
function stripXmlControlChars(value: string): string {
	let out = "";
	for (const char of value) {
		const code = char.charCodeAt(0);
		if (code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
			out += char;
		}
	}
	return out;
}

function escapeXml(value: string): string {
	return stripXmlControlChars(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function escapeCsvField(value: string): string {
	if (/[",\n\r]/.test(value)) {
		return `"${value.replace(/"/g, '""')}"`;
	}
	return value;
}

function absoluteUrl(siteUrl: string, path: string): string {
	const origin = siteUrl.replace(/\/$/, "");
	return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
}

function clip(value: string, max: number): string {
	const trimmed = value.replace(/\s+/g, " ").trim();
	return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
}

/** PDP path with grade + attribute query params (matches storefront `productHref`). */
export function buildVariantPdpPath(product: Pick<Product, "categorySlug" | "slug">, variant: Variant): string {
	const base = `/${product.categorySlug}/${product.slug}`;
	const params = new URLSearchParams();
	params.set("grade", variant.gradeSlug);
	for (const [attributeSlug, raw] of Object.entries(variant.attributes ?? {})) {
		const value = Array.isArray(raw) ? raw[0] : raw;
		if (value) {
			params.set(attributeSlug, value);
		}
	}
	const query = params.toString();
	return query ? `${base}?${query}` : base;
}

function gradeLabelFor(categorySlug: string, gradeSlug: string, grades: GradeDescriptor[]): string {
	return grades.find((grade) => grade.categorySlug === categorySlug && grade.slug === gradeSlug)?.label ?? gradeSlug;
}

interface VariantAttributeLabel {
	slug: string;
	name: string;
	value: string;
}

function attributeLabelsForVariant(variant: Variant, categorySlug: string, attributes: AttributeDescriptor[]): VariantAttributeLabel[] {
	const descriptorsBySlug = new Map(attributes.filter((attribute) => attribute.categorySlug === categorySlug).map((attribute) => [attribute.slug, attribute]));
	const labels: VariantAttributeLabel[] = [];
	for (const attributeSlug of Object.keys(variant.attributes ?? {})) {
		const descriptor = descriptorsBySlug.get(attributeSlug);
		const raw = variant.attributes[attributeSlug];
		const value = Array.isArray(raw) ? raw[0] : raw;
		if (!value) {
			continue;
		}
		const name = descriptor?.label?.trim() || attributeSlug;
		const display = variant.attributeDisplay?.[attributeSlug]?.trim();
		if (display) {
			labels.push({ slug: attributeSlug, name, value: display });
			continue;
		}
		const optionLabel = descriptor?.options.find((option) => option.value === value)?.label ?? value;
		const unit = descriptor?.unit?.trim();
		labels.push({ slug: attributeSlug, name, value: unit && !optionLabel.toLowerCase().endsWith(unit.toLowerCase()) ? `${optionLabel} ${unit}` : optionLabel });
	}
	return labels;
}

/** @deprecated kept for callers; use `resolveGradeCondition`. */
export function resolveMerchantCondition(gradeSlug: string, gradeLabel: string): MerchantFeedCondition {
	return resolveGradeCondition(gradeSlug, gradeLabel);
}

/**
 * Google product taxonomy ids we can map with confidence from a category
 * slug/label. Anything else is left to Google's auto-categorisation (the
 * attribute is optional) rather than guessed.
 */
const GOOGLE_CATEGORY_RULES: ReadonlyArray<{ pattern: RegExp; id: string }> = [
	{ pattern: /\b(accessor(y|ies)|charger|cable|case|cover|protector)\b/, id: "264" }, // Mobile Phone Accessories
	{ pattern: /\btablets?\b|\bipads?\b/, id: "4745" }, // Tablet Computers
	{ pattern: /\blaptops?\b|\bnotebooks?\b|\bmacbooks?\b/, id: "328" }, // Laptops
	{ pattern: /\b(mobiles?|phones?|smartphones?|cell\s*phones?|iphones?)\b/, id: "267" }, // Mobile Phones
];

export function resolveGoogleProductCategory(category: Pick<MerchantFeedCategoryRef, "slug" | "label" | "googleProductCategory"> | undefined): string | undefined {
	if (!category) return undefined;
	const explicit = category.googleProductCategory?.trim();
	if (explicit) return explicit;
	const haystack = `${category.slug.replace(/[-_]+/g, " ")} ${category.label}`.toLowerCase();
	return GOOGLE_CATEGORY_RULES.find((rule) => rule.pattern.test(haystack))?.id;
}

function buildVariantTitle(product: Product, condition: ItemCondition, gradeLabel: string, attributeLabels: VariantAttributeLabel[]): string {
	const attributeSnippet =
		attributeLabels.length > 0
			? ` ${attributeLabels
					.slice(0, 3)
					.map((label) => label.value)
					.join(" ")}`
			: "";
	// Brand + model + key attributes first (what shoppers search), condition last.
	const conditionLead = condition === "new" ? "" : ` - ${conditionAdjective(condition)}`;
	const gradeSnippet = gradeLabel && gradeLabel.toLowerCase() !== conditionAdjective(condition).toLowerCase() ? ` (${gradeLabel})` : "";
	return clip(`${productDisplayName(product.brandName, product.name)}${attributeSnippet}${conditionLead}${gradeSnippet}`, TITLE_MAX);
}

function buildVariantDescription(product: Product, condition: ItemCondition, gradeLabel: string, storeName: string, attributeLabels: VariantAttributeLabel[]): string {
	const seoDescription = product.seo?.description?.trim();
	const attributeLead = attributeLabels.length > 0 ? ` ${attributeLabels.map((label) => `${label.name}: ${label.value}`).join(", ")}.` : "";
	const conditionLead = `${conditionAdjective(condition)} ${productDisplayName(product.brandName, product.name)}, ${gradeLabel} grade.`;
	const body = seoDescription ? `${seoDescription} ${conditionLead}${attributeLead}` : `${conditionLead}${attributeLead} Inspected and graded, with warranty from ${storeName}.`;
	return clip(body, DESCRIPTION_MAX);
}

export function formatMerchantPrice(amount: number, currency: string = STORE_CURRENCY): string {
	return `${(Math.round(amount * 100) / 100).toFixed(Number.isInteger(amount) ? 0 : 2)} ${currency}`;
}

function productImageLinks(product: Product): string[] {
	return product.images.map((image) => image?.variants?.detail?.trim() || image?.variants?.full?.trim() || "").filter((url) => /^https?:\/\//i.test(url));
}

function feedItemId(productId: string, variantId: string): string {
	const id = `${productId}_${variantId}`;
	return id.length > ID_MAX ? id.slice(0, ID_MAX) : id;
}

function shippingFor(priceRupees: number, policy: MerchantFeedShippingPolicy | undefined, currency: string, country: string): MerchantFeedShipping | undefined {
	const fee = policy?.courierFlatFeeRupees;
	if (typeof fee !== "number" || !Number.isFinite(fee) || fee < 0) {
		return undefined;
	}
	const threshold = policy?.freeDeliveryThresholdRupees ?? 0;
	const cost = threshold > 0 && priceRupees >= threshold ? 0 : fee;
	return { country, price: formatMerchantPrice(cost, currency) };
}

export function buildMerchantFeedRows(input: MerchantFeedBuildInput): MerchantFeedRow[] {
	const { products, grades, attributes, siteUrl, storeName } = input;
	const currency = input.currency ?? STORE_CURRENCY;
	const country = input.country ?? STORE_COUNTRY;
	const categoriesBySlug = new Map((input.categories ?? []).map((category) => [category.slug, category]));
	const rows: MerchantFeedRow[] = [];

	for (const product of products) {
		const images = productImageLinks(product);
		const imageLink = images[0];
		if (!imageLink) {
			// image_link is required — an imageless item is disapproved anyway.
			continue;
		}
		const category = categoriesBySlug.get(product.categorySlug);
		const categoryLabel = category?.label ?? product.categorySlug;
		const googleProductCategory = resolveGoogleProductCategory(category);
		const productType = [categoryLabel, product.brandName].filter(Boolean).join(" > ");

		// Title attributes = the dimensions that actually distinguish this
		// product's sellable variants (storage, colour, …). Constant ones
		// ("Type: Powerbanks") are noise in a Shopping title; they stay in
		// product_detail.
		const sellable = product.variants.filter((variant) => isVariantInStock(variant) && variant.priceRupees > 0);
		const distinguishing = new Set(
			[...new Set(sellable.flatMap((variant) => Object.keys(variant.attributes ?? {})))].filter((slug) => {
				const values = new Set(sellable.map((variant) => JSON.stringify(variant.attributes?.[slug] ?? null)));
				return values.size > 1 || /^(colou?r|storage|capacity|size)$/i.test(slug);
			}),
		);

		for (const variant of product.variants) {
			if (!isVariantInStock(variant) || !(variant.priceRupees > 0)) {
				continue;
			}

			const gradeLabel = gradeLabelFor(product.categorySlug, variant.gradeSlug, grades);
			const condition = resolveGradeCondition(variant.gradeSlug, gradeLabel);
			const attributeLabels = attributeLabelsForVariant(variant, product.categorySlug, attributes);
			const colorLabel = attributeLabels.find((label) => /^colou?r$/i.test(label.slug))?.value;
			const salePriceRupees = input.resolveSalePrice?.(product, variant) ?? null;

			rows.push({
				id: feedItemId(product.id, variant.id),
				itemGroupId: product.id,
				title: buildVariantTitle(
					product,
					condition,
					gradeLabel,
					attributeLabels.filter((label) => distinguishing.has(label.slug)),
				),
				description: buildVariantDescription(product, condition, gradeLabel, storeName, attributeLabels),
				link: absoluteUrl(siteUrl, buildVariantPdpPath(product, variant)),
				imageLink,
				additionalImageLinks: images.slice(1, 1 + ADDITIONAL_IMAGES_MAX),
				availability: "in_stock",
				price: formatMerchantPrice(variant.priceRupees, currency),
				salePrice: salePriceRupees !== null && salePriceRupees > 0 && salePriceRupees < variant.priceRupees ? formatMerchantPrice(salePriceRupees, currency) : undefined,
				brand: product.brandName,
				condition,
				identifierExists: false,
				googleProductCategory,
				productType,
				color: colorLabel,
				productDetails: [
					{ sectionName: "Condition", attributeName: "Grade", attributeValue: gradeLabel },
					...attributeLabels
						.filter((label) => !/^colou?r$/i.test(label.slug))
						.map((label) => ({ sectionName: "Specifications", attributeName: label.name, attributeValue: label.value })),
				],
				shipping: shippingFor(salePriceRupees ?? variant.priceRupees, input.shipping, currency, country),
				customLabel0: gradeLabel,
			});
		}
	}

	return rows;
}

function xmlTag(name: string, value: string | undefined): string | null {
	return value ? `      <${name}>${escapeXml(value)}</${name}>` : null;
}

export function serializeMerchantFeedXml(rows: MerchantFeedRow[], channel: { title: string; link: string; description: string }): string {
	const items = rows
		.map((row) => {
			const lines = [
				xmlTag("g:id", row.id),
				xmlTag("g:item_group_id", row.itemGroupId),
				xmlTag("title", row.title),
				xmlTag("description", row.description),
				xmlTag("link", row.link),
				xmlTag("g:image_link", row.imageLink),
				...row.additionalImageLinks.map((url) => xmlTag("g:additional_image_link", url)),
				xmlTag("g:availability", row.availability),
				xmlTag("g:price", row.price),
				xmlTag("g:sale_price", row.salePrice),
				xmlTag("g:brand", row.brand),
				xmlTag("g:condition", row.condition),
				xmlTag("g:gtin", row.gtin),
				xmlTag("g:mpn", row.mpn),
				xmlTag("g:identifier_exists", row.identifierExists ? "yes" : "no"),
				xmlTag("g:google_product_category", row.googleProductCategory),
				xmlTag("g:product_type", row.productType),
				xmlTag("g:color", row.color),
				...row.productDetails.map(
					(detail) =>
						`      <g:product_detail>\n        <g:section_name>${escapeXml(detail.sectionName)}</g:section_name>\n        <g:attribute_name>${escapeXml(detail.attributeName)}</g:attribute_name>\n        <g:attribute_value>${escapeXml(detail.attributeValue)}</g:attribute_value>\n      </g:product_detail>`,
				),
				row.shipping
					? `      <g:shipping>\n        <g:country>${escapeXml(row.shipping.country)}</g:country>\n        <g:price>${escapeXml(row.shipping.price)}</g:price>\n      </g:shipping>`
					: null,
				xmlTag("g:custom_label_0", row.customLabel0),
			].filter((line): line is string => line !== null);
			return `    <item>\n${lines.join("\n")}\n    </item>`;
		})
		.join("\n");

	return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${escapeXml(channel.title)}</title>
    <link>${escapeXml(channel.link)}</link>
    <description>${escapeXml(channel.description)}</description>
${items}
  </channel>
</rss>
`;
}

const CSV_HEADERS = [
	"id",
	"item_group_id",
	"title",
	"description",
	"link",
	"image_link",
	"additional_image_link",
	"availability",
	"price",
	"sale_price",
	"brand",
	"condition",
	"gtin",
	"mpn",
	"identifier_exists",
	"google_product_category",
	"product_type",
	"color",
	"shipping",
	"custom_label_0",
] as const;

export function serializeMerchantFeedCsv(rows: MerchantFeedRow[]): string {
	const lines = [CSV_HEADERS.join(",")];
	for (const row of rows) {
		lines.push(
			[
				row.id,
				row.itemGroupId,
				row.title,
				row.description,
				row.link,
				row.imageLink,
				row.additionalImageLinks.join(","),
				row.availability,
				row.price,
				row.salePrice ?? "",
				row.brand,
				row.condition,
				row.gtin ?? "",
				row.mpn ?? "",
				row.identifierExists ? "yes" : "no",
				row.googleProductCategory ?? "",
				row.productType,
				row.color ?? "",
				// Google CSV sub-attribute syntax: country:region:service:price
				row.shipping ? `${row.shipping.country}:::${row.shipping.price}` : "",
				row.customLabel0 ?? "",
			]
				.map(escapeCsvField)
				.join(","),
		);
	}
	return `${lines.join("\n")}\n`;
}
