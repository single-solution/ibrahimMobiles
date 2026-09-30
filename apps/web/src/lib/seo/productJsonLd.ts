/**
 * Product JSON-LD (ProductGroup + hasVariant) with Merchant-listing fields:
 * per-grade `itemCondition`, `variesBy`, shipping and return policy.
 */

import type { AttributeDescriptor, Product, ProductSeoFacts, Variant } from "@store/shared";
import { buildProductSeoDescription, buildProductSeoFacts, isVariantInStock } from "@store/shared";

import { productAbsoluteUrl } from "@/lib/catalog/productPaths";
import { selectionFromVariant } from "@/lib/catalog/pdpSelection";

import { humanizeSlug, type BrandRef, type CategoryRef, type SeoSettings } from "./jsonLdShared";

function resolveGradeLabel(gradeSlug: string, gradeLabels: Record<string, string> | undefined): string {
	return gradeLabels?.[gradeSlug]?.trim() || humanizeSlug(gradeSlug);
}

function resolveAttributeSnippet(variant: Variant, attributes: AttributeDescriptor[] | undefined): string {
	if (!attributes || attributes.length === 0) {
		return "";
	}
	const descriptorsBySlug = new Map(attributes.map((descriptor) => [descriptor.slug, descriptor]));
	const parts: string[] = [];
	for (const attributeSlug of Object.keys(variant.attributes ?? {})) {
		const descriptor = descriptorsBySlug.get(attributeSlug);
		const raw = variant.attributes[attributeSlug];
		const value = Array.isArray(raw) ? raw[0] : raw;
		if (!value) {
			continue;
		}
		const label = descriptor?.options.find((option) => option.value === value)?.label ?? value;
		parts.push(label);
	}
	return parts.slice(0, 3).join(", ");
}

function buildVariantDisplayName(
	product: Product,
	variant: Variant,
	brandName: string,
	gradeLabels: Record<string, string> | undefined,
	attributes: AttributeDescriptor[] | undefined,
): string {
	const gradeLabel = resolveGradeLabel(variant.gradeSlug, gradeLabels);
	const attributeSnippet = resolveAttributeSnippet(variant, attributes);
	const base = `${brandName} ${product.name}`.trim();
	if (attributeSnippet) {
		return `${base} (${gradeLabel}, ${attributeSnippet})`;
	}
	return `${base} (${gradeLabel})`;
}

/**
 * Merchant-listing policy inputs (from store settings). All optional so
 * callers without settings still get valid, if thinner, markup — we never
 * invent values that are not configured.
 */
export interface MerchantPolicyInput {
	/** Flat courier fee in PKR when delivery is not free. */
	courierFlatFeeRupees?: number;
	/** Order value (PKR) at/above which delivery is free; 0 = never free. */
	freeDeliveryThresholdRupees?: number;
	/** Moneyback / return window in days; 0 or unset = no return policy emitted. */
	moneybackDays?: number;
	/** Free-text delivery estimate, e.g. "3 to 5 working days". Parsed for `deliveryTime`. */
	deliveryNote?: string;
}

const SCHEMA_CONDITION = {
	new: "https://schema.org/NewCondition",
	refurbished: "https://schema.org/RefurbishedCondition",
	used: "https://schema.org/UsedCondition",
} as const;

/**
 * Map a grade to a schema.org `itemCondition`. Grades are admin-defined, so
 * this is a keyword heuristic on slug + label: "refurb…" → Refurbished,
 * "new" (but not "like new") → New, anything else → Used.
 */
export function itemConditionForGrade(gradeSlug: string, gradeLabel?: string): string {
	const haystack = `${gradeSlug} ${gradeLabel ?? ""}`.toLowerCase();
	if (haystack.includes("refurb")) {
		return SCHEMA_CONDITION.refurbished;
	}
	if (/\bnew\b/.test(haystack.replace(/-/g, " ")) && !/like[\s-]*new/.test(haystack)) {
		return SCHEMA_CONDITION.new;
	}
	return SCHEMA_CONDITION.used;
}

/** Parses "3 to 5 working days" / "2-4 days" / "3 days" → {min,max}. */
function parseDeliveryDays(note: string | undefined): { min: number; max: number } | null {
	if (!note) {
		return null;
	}
	const range = /(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*(?:working\s+|business\s+)?days?/i.exec(note);
	if (range) {
		const min = Number(range[1]);
		const max = Number(range[2]);
		return min <= max ? { min, max } : { min: max, max: min };
	}
	const single = /(\d{1,2})\s*(?:working\s+|business\s+)?days?/i.exec(note);
	if (single) {
		const days = Number(single[1]);
		return { min: days, max: days };
	}
	return null;
}

function shippingDetailsFor(priceRupees: number, merchant: MerchantPolicyInput | undefined): Record<string, unknown> | undefined {
	if (!merchant || typeof merchant.courierFlatFeeRupees !== "number" || merchant.courierFlatFeeRupees < 0) {
		return undefined;
	}
	const threshold = merchant.freeDeliveryThresholdRupees ?? 0;
	const isFree = threshold > 0 && priceRupees >= threshold;
	const details: Record<string, unknown> = {
		"@type": "OfferShippingDetails",
		shippingRate: {
			"@type": "MonetaryAmount",
			value: isFree ? 0 : merchant.courierFlatFeeRupees,
			currency: "PKR",
		},
		shippingDestination: {
			"@type": "DefinedRegion",
			addressCountry: "PK",
		},
	};
	const days = parseDeliveryDays(merchant.deliveryNote);
	if (days) {
		details.deliveryTime = {
			"@type": "ShippingDeliveryTime",
			handlingTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 1, unitCode: "DAY" },
			transitTime: { "@type": "QuantitativeValue", minValue: days.min, maxValue: days.max, unitCode: "DAY" },
		};
	}
	return details;
}

function returnPolicyFor(merchant: MerchantPolicyInput | undefined): Record<string, unknown> | undefined {
	const days = merchant?.moneybackDays;
	if (typeof days !== "number" || !Number.isFinite(days) || days <= 0) {
		return undefined;
	}
	return {
		"@type": "MerchantReturnPolicy",
		applicableCountry: "PK",
		returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
		merchantReturnDays: Math.round(days),
	};
}

function variantOffer(variant: Variant, offerUrl: string, itemCondition: string, merchant: MerchantPolicyInput | undefined): Record<string, unknown> {
	return {
		"@type": "Offer",
		url: offerUrl,
		priceCurrency: "PKR",
		price: variant.priceRupees,
		availability: isVariantInStock(variant) ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
		itemCondition,
		shippingDetails: shippingDetailsFor(variant.priceRupees, merchant),
		hasMerchantReturnPolicy: returnPolicyFor(merchant),
	};
}

/** Attribute slugs Google recognises in `variesBy` / as variant properties. */
const VARIES_BY_PROPERTY: Record<string, string> = {
	color: "color",
	colour: "color",
	size: "size",
	material: "material",
	pattern: "pattern",
};

function attributeValueLabel(variant: Variant, attributeSlug: string, attributes: AttributeDescriptor[] | undefined): string | null {
	const raw = variant.attributes?.[attributeSlug];
	const value = Array.isArray(raw) ? raw[0] : raw;
	if (!value) {
		return null;
	}
	const descriptor = attributes?.find((row) => row.slug === attributeSlug);
	return descriptor?.options.find((option) => option.value === value)?.label ?? value;
}

/* --------------------------------------------------------------------------
 * Product JSON-LD (ProductGroup + hasVariant)
 * ------------------------------------------------------------------------ */

export function productJsonLd({
	product,
	brand,
	category,
	settings,
	gradeLabels,
	attributes,
	facts,
	merchant,
}: {
	product: Product;
	brand: BrandRef | null;
	category: CategoryRef | null;
	settings: SeoSettings;
	gradeLabels?: Record<string, string>;
	attributes?: AttributeDescriptor[];
	facts?: ProductSeoFacts;
	/** Shipping + return policy inputs (store settings). */
	merchant?: MerchantPolicyInput;
}): Record<string, unknown> {
	const brandName = brand?.name ?? product.brandName;
	const canonicalUrl = productAbsoluteUrl(settings.siteUrl, product);
	const heroImage = product.images?.[0];
	const images = product.images.map((image) => image?.variants?.detail || image?.variants?.full).filter((url): url is string => typeof url === "string");
	const resolvedFacts = facts ?? buildProductSeoFacts(product, settings.siteName, { gradeLabels, attributes }, category?.label ?? "");
	const description = buildProductSeoDescription(resolvedFacts);
	const variantsForSchema = product.variants.length > 0 ? product.variants : [];

	const inStockVariants = variantsForSchema.filter((variant) => isVariantInStock(variant));
	const schemaVariants = inStockVariants.length > 0 ? inStockVariants : variantsForSchema;

	const variantImage = images[0] ?? heroImage?.variants.detail;
	const brandLd = brandName ? { "@type": "Brand", name: brandName } : undefined;

	// Dimensions that actually vary across the listed variants.
	const varyingAttributeSlugs = new Set<string>();
	for (const variant of schemaVariants) {
		for (const attributeSlug of Object.keys(variant.attributes ?? {})) {
			varyingAttributeSlugs.add(attributeSlug);
		}
	}
	const distinct = (pick: (variant: Variant) => string | null) => new Set(schemaVariants.map(pick).filter(Boolean)).size;
	const variesBy = new Set<string>();
	for (const attributeSlug of varyingAttributeSlugs) {
		const property = VARIES_BY_PROPERTY[attributeSlug.toLowerCase()];
		if (property && distinct((variant) => attributeValueLabel(variant, attributeSlug, attributes)) > 1) {
			variesBy.add(`https://schema.org/${property}`);
		}
	}
	if (distinct((variant) => itemConditionForGrade(variant.gradeSlug, gradeLabels?.[variant.gradeSlug])) > 1) {
		variesBy.add("https://schema.org/itemCondition");
	}

	const hasVariant = schemaVariants.map((variant) => {
		const selection = selectionFromVariant(variant);
		const variantUrl = productAbsoluteUrl(settings.siteUrl, product, { selection });
		const itemCondition = itemConditionForGrade(variant.gradeSlug, gradeLabels?.[variant.gradeSlug]);
		const variantLd: Record<string, unknown> = {
			"@type": "Product",
			sku: variant.id,
			name: buildVariantDisplayName(product, variant, brandName, gradeLabels, attributes),
			url: variantUrl,
			image: variantImage,
			brand: brandLd,
			itemCondition,
			offers: variantOffer(variant, variantUrl, itemCondition, merchant),
		};
		const additionalProperty: Array<Record<string, unknown>> = [];
		for (const attributeSlug of Object.keys(variant.attributes ?? {})) {
			const label = attributeValueLabel(variant, attributeSlug, attributes);
			if (!label) {
				continue;
			}
			const property = VARIES_BY_PROPERTY[attributeSlug.toLowerCase()];
			if (property) {
				variantLd[property] = label;
			} else {
				const descriptor = attributes?.find((row) => row.slug === attributeSlug);
				additionalProperty.push({ "@type": "PropertyValue", name: descriptor?.label ?? humanizeSlug(attributeSlug), value: label });
			}
		}
		if (additionalProperty.length > 0) {
			variantLd.additionalProperty = additionalProperty;
		}
		return variantLd;
	});

	const aggregateOffer: Record<string, unknown> = {
		"@type": "AggregateOffer",
		priceCurrency: "PKR",
		offerCount: schemaVariants.length,
		url: canonicalUrl,
	};
	if (resolvedFacts.minPriceRupees !== null) {
		aggregateOffer.lowPrice = resolvedFacts.minPriceRupees;
	}
	if (resolvedFacts.maxPriceRupees !== null) {
		aggregateOffer.highPrice = resolvedFacts.maxPriceRupees;
	}

	const jsonLd: Record<string, unknown> = {
		"@context": "https://schema.org",
		"@type": "ProductGroup",
		productGroupID: product.id,
		name: resolvedFacts.baseTitle,
		description,
		url: canonicalUrl,
		image: images.length > 0 ? images : heroImage ? [heroImage.variants.detail] : undefined,
		brand: brandLd,
		category: category?.label,
		offers: aggregateOffer,
	};

	if (variesBy.size > 0) {
		jsonLd.variesBy = Array.from(variesBy);
	}
	if (hasVariant.length > 0) {
		jsonLd.hasVariant = hasVariant;
	}

	return jsonLd;
}
