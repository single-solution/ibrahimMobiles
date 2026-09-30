/**
 * Schema.org JSON-LD generators. Used by every public storefront page
 * to publish structured data Google + Bing pick up for rich snippets.
 */

import type { AttributeDescriptor, GradeDescriptor, Product, ProductFaqEntry } from "@store/shared";
import { buildProductFaqEntries, buildProductSeoFacts, maxWarrantyDaysForVariants } from "@store/shared";

import { categoryHref, productAbsoluteUrl } from "@/lib/catalog/productPaths";
import { getDefaultVariant } from "@/lib/productSummary";

import type { CategoryRef, SeoSettings } from "./jsonLdShared";

/* Split by schema family; re-exported so `@/lib/seo/jsonLd` stays the one import site. */
export { itemConditionForGrade, productJsonLd, type MerchantPolicyInput } from "./productJsonLd";
export { organizationJsonLd, parseOpeningHours, websiteJsonLd } from "./organizationJsonLd";

/* --------------------------------------------------------------------------
 * Glossary JSON-LD (DefinedTerm + CollectionPage ItemList)
 * ------------------------------------------------------------------------ */

export function glossaryDefinedTermJsonLd(input: { name: string; description: string; url: string; termSetName: string }): Record<string, unknown> {
	return {
		"@context": "https://schema.org",
		"@type": "DefinedTerm",
		name: input.name,
		description: input.description,
		url: input.url,
		inDefinedTermSet: {
			"@type": "DefinedTermSet",
			name: input.termSetName,
		},
	};
}

export function glossaryCollectionJsonLd(input: { name: string; url: string; products: Product[]; settings: SeoSettings }): Record<string, unknown> {
	const items = input.products.slice(0, 24).map((product, index) => ({
		"@type": "ListItem",
		position: index + 1,
		url: productAbsoluteUrl(input.settings.siteUrl, product, {
			variant: getDefaultVariant(product),
		}),
		name: `${product.brandName} ${product.name}`,
	}));

	return {
		"@context": "https://schema.org",
		"@type": "CollectionPage",
		name: input.name,
		url: input.url,
		mainEntity: {
			"@type": "ItemList",
			itemListElement: items,
		},
	};
}

export function buildGlossaryFaqJsonLd(faqs: Array<{ question: string; answer: string }> | undefined): Record<string, unknown> | null {
	if (!faqs || faqs.length === 0) {
		return null;
	}
	return faqPageJsonLd(faqs);
}

/* --------------------------------------------------------------------------
 * FAQPage JSON-LD
 * ------------------------------------------------------------------------ */

export function faqPageJsonLd(entries: ProductFaqEntry[]): Record<string, unknown> | null {
	if (entries.length === 0) {
		return null;
	}
	return {
		"@context": "https://schema.org",
		"@type": "FAQPage",
		mainEntity: entries.map((entry) => ({
			"@type": "Question",
			name: entry.question,
			acceptedAnswer: {
				"@type": "Answer",
				text: entry.answer,
			},
		})),
	};
}

export function buildProductFaqJsonLd(
	product: Product,
	settings: SeoSettings,
	options: {
		categoryLabel?: string;
		gradeLabels?: Record<string, string>;
		attributes?: AttributeDescriptor[];
		grades?: GradeDescriptor[];
		maxWarrantyDays?: number;
	},
): Record<string, unknown> | null {
	const facts = buildProductSeoFacts(product, settings.siteName, options, options.categoryLabel ?? "");
	const gradeRefs =
		options.grades?.map((grade) => ({
			slug: grade.slug,
			label: grade.label,
			notes: grade.notes,
		})) ?? [];
	const entries = buildProductFaqEntries(facts, {
		grades: gradeRefs,
		maxWarrantyDays: options.maxWarrantyDays ?? maxWarrantyDaysForVariants(product.variants),
	});
	return faqPageJsonLd(entries);
}

/* --------------------------------------------------------------------------
 * BreadcrumbList JSON-LD
 * ------------------------------------------------------------------------ */

export function breadcrumbJsonLd(crumbs: { name: string; url: string }[]): Record<string, unknown> {
	return {
		"@context": "https://schema.org",
		"@type": "BreadcrumbList",
		itemListElement: crumbs.map((crumb, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: crumb.name,
			item: crumb.url,
		})),
	};
}

/* --------------------------------------------------------------------------
 * CollectionPage JSON-LD (category landings)
 * ------------------------------------------------------------------------ */

export function collectionPageJsonLd({
	category,
	products,
	settings,
	pageUrl,
	pageName,
}: {
	category: CategoryRef;
	products: Product[];
	settings: SeoSettings;
	pageUrl?: string;
	pageName?: string;
}): Record<string, unknown> {
	const url = pageUrl ?? `${settings.siteUrl}${categoryHref(category.slug)}`;
	const name = pageName ?? `${category.label} — ${settings.siteName}`;
	const items = products.slice(0, 24).map((product, index) => ({
		"@type": "ListItem",
		position: index + 1,
		url: productAbsoluteUrl(settings.siteUrl, product, {
			variant: getDefaultVariant(product),
		}),
		name: `${product.brandName} ${product.name}`,
	}));

	return {
		"@context": "https://schema.org",
		"@type": "CollectionPage",
		name,
		url,
		mainEntity: {
			"@type": "ItemList",
			itemListElement: items,
		},
	};
}

/* --------------------------------------------------------------------------
 * Convenience: pre-stringified <script> payload
 * ------------------------------------------------------------------------ */

export function jsonLdScriptContent(obj: Record<string, unknown>): string {
	return JSON.stringify(obj, (_key, value) => (value === undefined ? undefined : value)).replace(/</g, "\\u003c");
}
