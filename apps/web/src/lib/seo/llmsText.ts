/**
 * `llms.txt` / `llms-full.txt` bodies (https://llmstxt.org) for AI search
 * and answer engines (GEO). Every fact comes from store settings or the live
 * public catalog — nothing hardcoded, no invented phone numbers, addresses,
 * hours or delivery promises. Unset settings are simply left out.
 */

import {
	formatCurrencyCode,
	hasPolicyContent,
	isVariantInStock,
	POLICY_DOCUMENTS,
	policyPath,
	productDisplayName,
	STORE_CURRENCY,
	storeCountryName,
	type GradeDescriptor,
	type Product,
	type StoreSettings,
} from "@store/shared";

import type { CategoryMeta } from "@/lib/core";

export interface LlmsInput {
	baseUrl: string;
	storeName: string;
	store: StoreSettings;
	categories: CategoryMeta[];
	grades: GradeDescriptor[];
}

function line(label: string, value: string | undefined | null): string | null {
	const trimmed = value?.trim();
	return trimmed ? `- **${label}**: ${trimmed}` : null;
}

function currencyName(): string {
	try {
		return new Intl.DisplayNames(["en"], { type: "currency" }).of(STORE_CURRENCY) ?? STORE_CURRENCY;
	} catch {
		return STORE_CURRENCY;
	}
}

function paymentMethods(store: StoreSettings): string {
	const methods = [store.paymentCodEnabled ? "Cash on Delivery" : "", store.paymentBankTransferEnabled ? "Bank transfer" : ""].filter(Boolean);
	return methods.join(", ");
}

function storeFacts(input: LlmsInput): string[] {
	const { store, baseUrl } = input;
	const address = [store.storeAddressLine1, store.storeAddressLine2]
		.map((part) => part?.trim())
		.filter(Boolean)
		.join(", ");
	return [
		line("Website", baseUrl),
		line("Address", address),
		line("Opening hours", store.storeHours),
		line("Phone", store.supportPhone),
		line("WhatsApp", store.whatsappNumber),
		line("Email", store.supportEmail),
		line("Google Maps", store.socialGoogleMaps),
	].filter((entry): entry is string => entry !== null);
}

/** Links to the published `/policies/*` pages (empty documents are skipped — they 404). */
function policyLinks(store: StoreSettings, baseUrl: string): string[] {
	return POLICY_DOCUMENTS.filter((doc) => hasPolicyContent(store[doc.field])).map((doc) => `- [${doc.title}](${baseUrl}${policyPath(doc.slug)}): ${doc.summary}`);
}

function policyFacts(store: StoreSettings, country: string): string[] {
	const payments = paymentMethods(store);
	return [
		line("Currency", `${STORE_CURRENCY} (${currencyName()}); each product lists a price per grade and configuration`),
		line("Delivery", store.globalDeliveryNote ? `${store.globalDeliveryNote} across ${country}` : ""),
		line("Delivery fee", typeof store.courierFlatFeeRupees === "number" && store.courierFlatFeeRupees > 0 ? formatCurrencyCode(store.courierFlatFeeRupees) : ""),
		line(
			"Free delivery from",
			typeof store.freeDeliveryThresholdRupees === "number" && store.freeDeliveryThresholdRupees > 0 ? formatCurrencyCode(store.freeDeliveryThresholdRupees) : "",
		),
		line("Payment methods", payments),
		line("Returns", store.moneybackDays > 0 ? `${store.moneybackDays}-day moneyback` : ""),
		line("Warranty", "Per grade and variant; shown on each product page"),
	].filter((entry): entry is string => entry !== null);
}

function gradeSection(categories: CategoryMeta[], grades: GradeDescriptor[]): string {
	const blocks: string[] = [];
	for (const category of categories) {
		const rows = grades.filter((grade) => grade.categorySlug === category.slug);
		if (rows.length === 0) continue;
		blocks.push(`### ${category.label}\n${rows.map((grade) => `- **${grade.label}**${grade.notes?.trim() ? `: ${grade.notes.trim().replace(/\s+/g, " ")}` : ""}`).join("\n")}`);
	}
	return blocks.join("\n\n");
}

export function buildLlmsTxt(input: LlmsInput): string {
	const { baseUrl, storeName, store, categories, grades } = input;
	const country = storeCountryName();
	const active = categories.filter((category) => category.isActive);
	const summary = store.siteTagline?.trim() || `Inspected pre-owned and new phones, gadgets and accessories in ${country}.`;
	return [
		`# ${storeName}`,
		"",
		`> ${summary}`,
		"",
		`${storeName} sells graded pre-owned and new devices online and from its store in ${country}. Every listing shows its condition grade, price per configuration and stock.`,
		"",
		"## Store",
		...storeFacts(input),
		"",
		"## Policies",
		...policyFacts(store, country),
		...policyLinks(store, baseUrl),
		"",
		"## Shop",
		...active.map((category) => `- [${category.label}](${baseUrl}/${category.slug}): ${category.description?.trim() || `${category.label} at ${storeName}`}`),
		`- [Today's deals](${baseUrl}/deals): Current offers`,
		`- [About ${storeName}](${baseUrl}/about): How we inspect, grade and sell`,
		"",
		"## Condition grades",
		gradeSection(active, grades) || "Grades are listed on each product page.",
		"",
		"## Optional",
		`- [Full product index](${baseUrl}/llms-full.txt): Every in-stock product with price range, grades and URL`,
		`- [Sitemap](${baseUrl}/sitemap.xml)`,
		"",
	].join("\n");
}

const LLMS_FULL_PRODUCT_LIMIT = 3000;

export function buildLlmsFullTxt(input: LlmsInput & { products: Product[] }): string {
	const { baseUrl, storeName, store, categories, grades, products } = input;
	const country = storeCountryName();
	const gradeLabel = new Map(grades.map((grade) => [`${grade.categorySlug}:${grade.slug}`, grade.label]));
	const sections: string[] = [];
	let listed = 0;
	for (const category of categories.filter((row) => row.isActive)) {
		const rows = products.filter((product) => product.categorySlug === category.slug);
		const lines: string[] = [];
		for (const product of rows) {
			if (listed >= LLMS_FULL_PRODUCT_LIMIT) break;
			const inStock = product.variants.filter((variant) => isVariantInStock(variant) && variant.priceRupees > 0);
			if (inStock.length === 0) continue;
			const prices = inStock.map((variant) => variant.priceRupees);
			const min = Math.min(...prices);
			const max = Math.max(...prices);
			const price = min === max ? formatCurrencyCode(min) : `${formatCurrencyCode(min)} – ${formatCurrencyCode(max)}`;
			const gradesInStock = Array.from(new Set(inStock.map((variant) => gradeLabel.get(`${product.categorySlug}:${variant.gradeSlug}`) ?? variant.gradeSlug)));
			const url = `${baseUrl}/${product.categorySlug}/${product.slug}`;
			lines.push(
				`- [${productDisplayName(product.brandName, product.name)}](${url}): ${price}; grades in stock: ${gradesInStock.join(", ")}; ${inStock.length} configuration${inStock.length === 1 ? "" : "s"} available`,
			);
			listed += 1;
		}
		if (lines.length > 0) {
			sections.push(`## ${category.label}\n\nListing: ${baseUrl}/${category.slug}\n\n${lines.join("\n")}`);
		}
	}
	return [
		`# ${storeName} — full product index`,
		"",
		`> In-stock products at ${storeName} (${country}) with current price ranges in ${STORE_CURRENCY}, condition grades and product URLs. Prices and stock change often; the product page is authoritative.`,
		"",
		...storeFacts(input),
		...policyFacts(store, country),
		...policyLinks(store, baseUrl),
		"",
		sections.join("\n\n") || "No products are in stock right now.",
		"",
	].join("\n");
}
