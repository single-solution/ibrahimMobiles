/**
 * Schema.org JSON-LD builders (pure, framework-free, unit-tested).
 *
 * Every storefront page emits ONE `@graph` whose nodes reference each other
 * by stable `@id`s:
 *
 *   {siteUrl}/#organization   Organization (logo, sameAs, contactPoint)
 *   {siteUrl}/#store          LocalBusiness subtype — only when an address is configured
 *   {siteUrl}/#website        WebSite (+ SearchAction)
 *   {pageUrl}#webpage         WebPage / CollectionPage / ItemPage / AboutPage / ContactPage
 *   {pageUrl}#breadcrumb      BreadcrumbList
 *   {pageUrl}#product         ProductGroup (PDP)
 *   {pageUrl}#itemlist        ItemList (listings)
 *   {pageUrl}#faq             FAQPage (only with real, visible FAQs)
 *
 * Rules: never invent data (ratings / reviews only from real, approved,
 * verified-purchase reviews; no guessed address or hours), omit any field
 * that isn't configured, and keep currency / country env-driven via
 * `storeLocale.ts`.
 */

import { isVariantInStock } from "../catalog/variantAvailability";
import { STORE_COUNTRY, STORE_CURRENCY, STORE_LOCALE } from "../storeLocale";
import type { AttributeDescriptor, Product, Variant } from "../types";
import { resolveGradeCondition, SCHEMA_ITEM_CONDITION } from "./itemCondition";
import { buildVariantPdpPath } from "./merchantFeed";
import { productDisplayName } from "./productName";

export type JsonLdNode = Record<string, unknown>;

/* ───────────────────────────── ids & helpers ───────────────────────────── */

function trimOrigin(siteUrl: string): string {
	return siteUrl.trim().replace(/\/+$/, "");
}

export function siteSchemaIds(siteUrl: string): { organization: string; website: string; localBusiness: string } {
	const origin = trimOrigin(siteUrl);
	return {
		organization: `${origin}/#organization`,
		website: `${origin}/#website`,
		localBusiness: `${origin}/#store`,
	};
}

export function pageSchemaIds(pageUrl: string): { webpage: string; breadcrumb: string; product: string; itemList: string; faq: string; primaryImage: string } {
	const url = pageUrl.split("#")[0]!;
	return {
		webpage: `${url}#webpage`,
		breadcrumb: `${url}#breadcrumb`,
		product: `${url}#product`,
		itemList: `${url}#itemlist`,
		faq: `${url}#faq`,
		primaryImage: `${url}#primaryimage`,
	};
}

function nonEmpty(value: string | undefined | null): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}

/** Drop `undefined` / empty-array fields so the markup only carries real data. */
function compact<T extends JsonLdNode>(node: T): T {
	const out: JsonLdNode = {};
	for (const [key, value] of Object.entries(node)) {
		if (value === undefined || value === null) continue;
		if (Array.isArray(value) && value.length === 0) continue;
		out[key] = value;
	}
	return out as T;
}

/** `{"@context", "@graph"}` wrapper; null/undefined nodes are skipped. */
export function jsonLdGraph(nodes: ReadonlyArray<JsonLdNode | null | undefined | false>): JsonLdNode {
	return {
		"@context": "https://schema.org",
		"@graph": nodes.filter((node): node is JsonLdNode => Boolean(node)),
	};
}

/** Safe `<script type="application/ld+json">` payload (no `</script>` breakout). */
export function serializeJsonLd(value: JsonLdNode): string {
	return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

/* ─────────────────────── Organization / LocalBusiness ─────────────────────── */

export type LocalBusinessType = "MobilePhoneStore" | "ElectronicsStore" | "Store";

export const LOCAL_BUSINESS_TYPES: readonly LocalBusinessType[] = ["MobilePhoneStore", "ElectronicsStore", "Store"];

export interface PostalAddressInput {
	street?: string;
	locality?: string;
	region?: string;
	postalCode?: string;
	/** ISO 3166-1 alpha-2; defaults to `STORE_COUNTRY`. */
	country?: string;
}

export interface StructuredDataStore {
	siteUrl: string;
	name: string;
	legalName?: string;
	description?: string;
	logoUrl?: string;
	/** Storefront photo for LocalBusiness `image`; falls back to the logo. */
	imageUrl?: string;
	telephone?: string;
	email?: string;
	sameAs?: string[];
	/** Free text, e.g. "Mon-Sat 11:00-22:00" — parsed; unparseable → omitted. */
	openingHours?: string;
	address?: PostalAddressInput;
	geo?: { latitude: number; longitude: number };
	/** Google Maps place URL → `hasMap`. */
	mapUrl?: string;
	priceRange?: string;
	businessType?: LocalBusinessType;
	/** Return window (days) → org-level `hasMerchantReturnPolicy`. */
	moneybackDays?: number;
	currency?: string;
	country?: string;
	language?: string;
}

function postalAddressNode(address: PostalAddressInput | undefined, country: string): JsonLdNode | undefined {
	const street = nonEmpty(address?.street);
	if (!street) {
		return undefined;
	}
	return compact({
		"@type": "PostalAddress",
		streetAddress: street,
		addressLocality: nonEmpty(address?.locality),
		addressRegion: nonEmpty(address?.region),
		postalCode: nonEmpty(address?.postalCode),
		addressCountry: (nonEmpty(address?.country) ?? country).toUpperCase(),
	});
}

function validGeo(geo: StructuredDataStore["geo"]): JsonLdNode | undefined {
	if (!geo) return undefined;
	const { latitude, longitude } = geo;
	if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
		return undefined;
	}
	if (latitude === 0 && longitude === 0) return undefined;
	return { "@type": "GeoCoordinates", latitude, longitude };
}

export function merchantReturnPolicyNode(moneybackDays: number | undefined, country: string = STORE_COUNTRY): JsonLdNode | undefined {
	if (typeof moneybackDays !== "number" || !Number.isFinite(moneybackDays) || moneybackDays <= 0) {
		return undefined;
	}
	return {
		"@type": "MerchantReturnPolicy",
		applicableCountry: country,
		returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
		merchantReturnDays: Math.round(moneybackDays),
	};
}

export function organizationNode(store: StructuredDataStore): JsonLdNode {
	const ids = siteSchemaIds(store.siteUrl);
	const country = store.country ?? STORE_COUNTRY;
	const telephone = nonEmpty(store.telephone);
	const email = nonEmpty(store.email);
	const logo = nonEmpty(store.logoUrl);
	return compact({
		"@type": "Organization",
		"@id": ids.organization,
		name: store.name,
		legalName: nonEmpty(store.legalName) && store.legalName !== store.name ? nonEmpty(store.legalName) : undefined,
		url: `${trimOrigin(store.siteUrl)}/`,
		description: nonEmpty(store.description),
		logo: logo ? { "@type": "ImageObject", "@id": `${trimOrigin(store.siteUrl)}/#logo`, url: logo, contentUrl: logo } : undefined,
		image: logo ? { "@id": `${trimOrigin(store.siteUrl)}/#logo` } : undefined,
		sameAs: (store.sameAs ?? []).map((url) => url.trim()).filter((url) => /^https?:\/\//i.test(url)),
		telephone,
		email,
		contactPoint:
			telephone || email
				? [
						compact({
							"@type": "ContactPoint",
							contactType: "customer service",
							telephone,
							email,
							areaServed: country,
						}),
					]
				: undefined,
		hasMerchantReturnPolicy: merchantReturnPolicyNode(store.moneybackDays, country),
	});
}

/**
 * LocalBusiness subtype node. Returns `null` without a street address —
 * Google requires `address` for local business markup and we never guess it.
 */
export function localBusinessNode(store: StructuredDataStore): JsonLdNode | null {
	const country = store.country ?? STORE_COUNTRY;
	const address = postalAddressNode(store.address, country);
	if (!address) {
		return null;
	}
	const ids = siteSchemaIds(store.siteUrl);
	const image = nonEmpty(store.imageUrl) ?? nonEmpty(store.logoUrl);
	return compact({
		"@type": store.businessType ?? "MobilePhoneStore",
		"@id": ids.localBusiness,
		name: store.name,
		url: `${trimOrigin(store.siteUrl)}/`,
		description: nonEmpty(store.description),
		image,
		logo: nonEmpty(store.logoUrl) ? { "@id": `${trimOrigin(store.siteUrl)}/#logo` } : undefined,
		telephone: nonEmpty(store.telephone),
		email: nonEmpty(store.email),
		address,
		geo: validGeo(store.geo),
		hasMap: nonEmpty(store.mapUrl),
		openingHoursSpecification: parseOpeningHours(store.openingHours) ?? undefined,
		priceRange: nonEmpty(store.priceRange),
		currenciesAccepted: store.currency ?? STORE_CURRENCY,
		sameAs: (store.sameAs ?? []).map((url) => url.trim()).filter((url) => /^https?:\/\//i.test(url)),
		parentOrganization: { "@id": ids.organization },
	});
}

export function websiteNode(store: Pick<StructuredDataStore, "siteUrl" | "name" | "description" | "language">): JsonLdNode {
	const ids = siteSchemaIds(store.siteUrl);
	const origin = trimOrigin(store.siteUrl);
	return compact({
		"@type": "WebSite",
		"@id": ids.website,
		url: `${origin}/`,
		name: store.name,
		description: nonEmpty(store.description),
		inLanguage: store.language ?? STORE_LOCALE,
		publisher: { "@id": ids.organization },
		potentialAction: {
			"@type": "SearchAction",
			target: { "@type": "EntryPoint", urlTemplate: `${origin}/?q={search_term_string}` },
			"query-input": "required name=search_term_string",
		},
	});
}

/** Site-wide nodes every page graph carries (Organization, LocalBusiness?, WebSite). */
export function siteGraphNodes(store: StructuredDataStore): JsonLdNode[] {
	return [organizationNode(store), localBusinessNode(store), websiteNode(store)].filter((node): node is JsonLdNode => Boolean(node));
}

/* ──────────────────────────── Opening hours ──────────────────────────── */

const DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const DAY_ALIASES: Record<string, number> = {
	mo: 0,
	mon: 0,
	monday: 0,
	tu: 1,
	tue: 1,
	tues: 1,
	tuesday: 1,
	we: 2,
	wed: 2,
	wednesday: 2,
	th: 3,
	thu: 3,
	thur: 3,
	thurs: 3,
	thursday: 3,
	fr: 4,
	fri: 4,
	friday: 4,
	sa: 5,
	sat: 5,
	saturday: 5,
	su: 6,
	sun: 6,
	sunday: 6,
};

/** "11", "11:30", "11 AM", "9pm" → "HH:MM" (24h), or null. */
function parseClock(raw: string): string | null {
	const match = /^(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?$/i.exec(raw.trim());
	if (!match) {
		return null;
	}
	let hours = Number(match[1]);
	const minutes = Number(match[2] ?? "0");
	const meridiem = match[3]?.toLowerCase().replace(/\./g, "");
	if (meridiem) {
		if (hours < 1 || hours > 12) return null;
		if (meridiem === "pm" && hours !== 12) hours += 12;
		if (meridiem === "am" && hours === 12) hours = 0;
	}
	if (hours > 24 || minutes > 59) {
		return null;
	}
	return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Parse free-text store hours into `openingHoursSpecification`. Accepts
 * e.g. "Mo-Sa 11:00-22:00", "Mon–Sat · 11 AM – 9 PM", "Mon-Fri 10am-8pm,
 * Sat 11am-6pm". A trailing zone note like "(PKT)" is ignored. Returns
 * `null` for anything it can't read unambiguously — no hours beats wrong hours.
 */
export function parseOpeningHours(text: string | undefined): JsonLdNode[] | null {
	if (!text?.trim()) {
		return null;
	}
	const specs: JsonLdNode[] = [];
	for (const segment of text.split(/[,;\n]+/)) {
		const cleaned = segment
			.replace(/\([^)]*\)/g, " ")
			.replace(/[·•|]/g, " ")
			.replace(/[–—]/g, "-")
			.replace(/\s+/g, " ")
			.trim();
		if (!cleaned) {
			continue;
		}
		const match = /^([a-z]+)(?:\s*-\s*([a-z]+))?\s*:?\s+(.+?)\s*-\s*(.+)$/i.exec(cleaned);
		if (!match) {
			return null;
		}
		const startDay = DAY_ALIASES[match[1]!.toLowerCase()];
		const endDay = match[2] ? DAY_ALIASES[match[2].toLowerCase()] : startDay;
		const opens = parseClock(match[3]!);
		const closes = parseClock(match[4]!);
		if (startDay === undefined || endDay === undefined || !opens || !closes) {
			return null;
		}
		const days: string[] = [];
		for (let offset = 0; offset < 7; offset += 1) {
			const day = (startDay + offset) % 7;
			days.push(DAY_ORDER[day]!);
			if (day === endDay) break;
		}
		specs.push({ "@type": "OpeningHoursSpecification", dayOfWeek: days, opens, closes });
	}
	return specs.length > 0 ? specs : null;
}

/* ─────────────────────────── WebPage / breadcrumbs ─────────────────────────── */

export type WebPageType = "WebPage" | "CollectionPage" | "ItemPage" | "AboutPage" | "ContactPage" | "SearchResultsPage";

export interface WebPageInput {
	siteUrl: string;
	url: string;
	name: string;
	description?: string;
	type?: WebPageType | WebPageType[];
	hasBreadcrumb?: boolean;
	mainEntityId?: string;
	primaryImageUrl?: string;
	/** `@id` of the entity the page is about (e.g. the LocalBusiness on About). */
	aboutId?: string;
	language?: string;
}

export function webPageNode(input: WebPageInput): JsonLdNode {
	const ids = pageSchemaIds(input.url);
	const site = siteSchemaIds(input.siteUrl);
	const image = nonEmpty(input.primaryImageUrl);
	return compact({
		"@type": input.type ?? "WebPage",
		"@id": ids.webpage,
		url: input.url,
		name: input.name,
		description: nonEmpty(input.description),
		inLanguage: input.language ?? STORE_LOCALE,
		isPartOf: { "@id": site.website },
		about: input.aboutId ? { "@id": input.aboutId } : undefined,
		breadcrumb: input.hasBreadcrumb ? { "@id": ids.breadcrumb } : undefined,
		mainEntity: input.mainEntityId ? { "@id": input.mainEntityId } : undefined,
		primaryImageOfPage: image ? { "@type": "ImageObject", "@id": ids.primaryImage, url: image, contentUrl: image } : undefined,
	});
}

export interface BreadcrumbCrumb {
	name: string;
	url: string;
}

export function breadcrumbNode(pageUrl: string, crumbs: ReadonlyArray<BreadcrumbCrumb>): JsonLdNode | null {
	const items = crumbs.filter((crumb) => crumb.name.trim() && crumb.url.trim());
	if (items.length === 0) {
		return null;
	}
	return {
		"@type": "BreadcrumbList",
		"@id": pageSchemaIds(pageUrl).breadcrumb,
		itemListElement: items.map((crumb, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: crumb.name.trim(),
			item: crumb.url,
		})),
	};
}

/* ───────────────────────────── ItemList / FAQ ───────────────────────────── */

export interface ItemListEntry {
	url: string;
	name: string;
	image?: string;
}

export function itemListNode(pageUrl: string, entries: ReadonlyArray<ItemListEntry>, name?: string): JsonLdNode | null {
	if (entries.length === 0) {
		return null;
	}
	return compact({
		"@type": "ItemList",
		"@id": pageSchemaIds(pageUrl).itemList,
		name: nonEmpty(name),
		numberOfItems: entries.length,
		itemListOrder: "https://schema.org/ItemListUnordered",
		itemListElement: entries.map((entry, index) =>
			compact({
				"@type": "ListItem",
				position: index + 1,
				url: entry.url,
				name: entry.name,
				image: nonEmpty(entry.image),
			}),
		),
	});
}

export interface FaqEntryInput {
	question: string;
	answer: string;
}

/** FAQPage node — callers must render the same Q&A visibly on the page. */
export function faqPageNode(pageUrl: string, entries: ReadonlyArray<FaqEntryInput>): JsonLdNode | null {
	const valid = entries.filter((entry) => entry.question.trim() && entry.answer.trim());
	if (valid.length === 0) {
		return null;
	}
	return {
		"@type": "FAQPage",
		"@id": pageSchemaIds(pageUrl).faq,
		url: pageUrl,
		mainEntity: valid.map((entry) => ({
			"@type": "Question",
			name: entry.question.trim(),
			acceptedAnswer: { "@type": "Answer", text: entry.answer.trim() },
		})),
	};
}

/* ─────────────────────────────── Product ─────────────────────────────── */

/**
 * Merchant-listing policy inputs (from store settings). All optional; we
 * never emit a value that isn't configured.
 */
export interface MerchantPolicyInput {
	/** Flat courier fee when delivery is not free. */
	courierFlatFeeRupees?: number;
	/** Order value at/above which delivery is free; 0 = never free. */
	freeDeliveryThresholdRupees?: number;
	/** Return window in days; 0 or unset = no return policy emitted. */
	moneybackDays?: number;
	/** Free-text delivery estimate, e.g. "3 to 5 working days". Parsed for `deliveryTime`. */
	deliveryNote?: string;
}

/** Parses "3 to 5 working days" / "2-4 days" / "3 days" → {min,max}. */
export function parseDeliveryDays(note: string | undefined): { min: number; max: number } | null {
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

/** Shipping cost for one unit at `priceRupees` (0 when over the free threshold), or null when unconfigured. */
export function shippingCostFor(priceRupees: number, merchant: MerchantPolicyInput | undefined): number | null {
	if (!merchant || typeof merchant.courierFlatFeeRupees !== "number" || !Number.isFinite(merchant.courierFlatFeeRupees) || merchant.courierFlatFeeRupees < 0) {
		return null;
	}
	const threshold = merchant.freeDeliveryThresholdRupees ?? 0;
	return threshold > 0 && priceRupees >= threshold ? 0 : merchant.courierFlatFeeRupees;
}

function shippingDetailsNode(priceRupees: number, merchant: MerchantPolicyInput | undefined, currency: string, country: string): JsonLdNode | undefined {
	const cost = shippingCostFor(priceRupees, merchant);
	if (cost === null) {
		return undefined;
	}
	const details: JsonLdNode = {
		"@type": "OfferShippingDetails",
		shippingRate: { "@type": "MonetaryAmount", value: cost, currency },
		shippingDestination: { "@type": "DefinedRegion", addressCountry: country },
	};
	const days = parseDeliveryDays(merchant?.deliveryNote);
	if (days) {
		details.deliveryTime = {
			"@type": "ShippingDeliveryTime",
			handlingTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 1, unitCode: "DAY" },
			transitTime: { "@type": "QuantitativeValue", minValue: days.min, maxValue: days.max, unitCode: "DAY" },
		};
	}
	return details;
}

/** Attribute slugs Google recognises in `variesBy` / as variant properties. */
const VARIES_BY_PROPERTY: Record<string, string> = {
	color: "color",
	colour: "color",
	size: "size",
	material: "material",
	pattern: "pattern",
};

function humanizeSlug(slug: string): string {
	return slug
		.split("-")
		.filter(Boolean)
		.map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
		.join(" ");
}

export function variantAttributeLabel(variant: Variant, attributeSlug: string, attributes: ReadonlyArray<AttributeDescriptor> | undefined): string | null {
	const raw = variant.attributes?.[attributeSlug];
	const value = Array.isArray(raw) ? raw[0] : raw;
	if (!value) {
		return null;
	}
	const display = variant.attributeDisplay?.[attributeSlug]?.trim();
	if (display) {
		return display;
	}
	const descriptor = attributes?.find((row) => row.slug === attributeSlug);
	const label = descriptor?.options.find((option) => option.value === value)?.label ?? value;
	const unit = descriptor?.unit?.trim();
	return unit && !label.toLowerCase().endsWith(unit.toLowerCase()) ? `${label} ${unit}` : label;
}

function gradeLabelFor(gradeSlug: string, gradeLabels: Record<string, string> | undefined): string {
	return gradeLabels?.[gradeSlug]?.trim() || humanizeSlug(gradeSlug);
}

export function productImageUrls(product: Pick<Product, "images">): string[] {
	return product.images.map((image) => image?.variants?.detail || image?.variants?.full).filter((url): url is string => typeof url === "string" && url.trim().length > 0);
}

/** ISO date `days` from `now` — Google recommends `priceValidUntil` on offers. */
export function priceValidUntilDate(now: Date = new Date(), days = 30): string {
	const until = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
	return until.toISOString().slice(0, 10);
}

export interface ProductGroupInput {
	product: Product;
	siteUrl: string;
	/** Clean PDP URL (no query) — the group's canonical `url` and `@id` base. */
	canonicalUrl: string;
	brandName: string;
	categoryLabel?: string;
	description: string;
	gradeLabels?: Record<string, string>;
	attributes?: ReadonlyArray<AttributeDescriptor>;
	merchant?: MerchantPolicyInput;
	currency?: string;
	country?: string;
	/** Defaults to 30 days from now. */
	priceValidUntil?: string;
	/** Approved-review summary (`Product.ratingAverage` / `ratingCount`); emitted only when count ≥ 1. */
	rating?: { average: number; count: number } | null;
	/** Approved reviews visible on the page (a handful — Google reads a sample). */
	reviews?: ReadonlyArray<ProductReviewInput>;
}

export interface ProductReviewInput {
	rating: number;
	title?: string;
	body: string;
	authorName: string;
	/** ISO date. */
	datePublished: string;
}

/** `AggregateRating` from real approved reviews — `undefined` without any. */
export function aggregateRatingNode(rating: { average: number; count: number } | null | undefined): JsonLdNode | undefined {
	if (!rating || !(rating.count >= 1) || !(rating.average >= 1 && rating.average <= 5)) return undefined;
	return { "@type": "AggregateRating", ratingValue: rating.average, reviewCount: Math.floor(rating.count), bestRating: 5, worstRating: 1 };
}

export function reviewNode(review: ProductReviewInput): JsonLdNode | null {
	if (!(review.rating >= 1 && review.rating <= 5) || !review.body.trim()) return null;
	return compact({
		"@type": "Review",
		reviewRating: { "@type": "Rating", ratingValue: review.rating, bestRating: 5, worstRating: 1 },
		author: { "@type": "Person", name: review.authorName },
		datePublished: review.datePublished.slice(0, 10),
		name: nonEmpty(review.title),
		reviewBody: review.body.trim(),
	});
}

/**
 * `ProductGroup` + `hasVariant` (Google "product variants" markup). Only
 * in-stock variants are listed when any exist, so the SERP never shows a
 * price the shopper can't buy; with none in stock every variant is listed
 * as `OutOfStock`. `aggregateRating` / `review` appear only with at least
 * one approved review (never invented).
 */
export function productGroupNode(input: ProductGroupInput): JsonLdNode {
	const { product, brandName, gradeLabels, attributes, merchant } = input;
	const currency = input.currency ?? STORE_CURRENCY;
	const country = input.country ?? STORE_COUNTRY;
	const priceValidUntil = input.priceValidUntil ?? priceValidUntilDate();
	const origin = trimOrigin(input.siteUrl);
	const site = siteSchemaIds(origin);
	const ids = pageSchemaIds(input.canonicalUrl);
	const images = productImageUrls(product);
	const brandLd = brandName.trim() ? { "@type": "Brand", name: brandName.trim() } : undefined;
	const baseName = productDisplayName(brandName, product.name);

	const inStock = product.variants.filter((variant) => isVariantInStock(variant));
	const schemaVariants = inStock.length > 0 ? inStock : product.variants;

	const variesBy = new Set<string>();
	const distinct = (pick: (variant: Variant) => string | null) => new Set(schemaVariants.map(pick).filter(Boolean)).size;
	const attributeSlugs = new Set(schemaVariants.flatMap((variant) => Object.keys(variant.attributes ?? {})));
	for (const attributeSlug of attributeSlugs) {
		const property = VARIES_BY_PROPERTY[attributeSlug.toLowerCase()];
		if (property && distinct((variant) => variantAttributeLabel(variant, attributeSlug, attributes)) > 1) {
			variesBy.add(`https://schema.org/${property}`);
		}
	}
	// `itemCondition` is deliberately NOT a `variesBy` value — Google only
	// accepts color/size/material/pattern/suggestedAge/suggestedGender there;
	// condition is carried per variant instead.

	const hasVariant = schemaVariants.map((variant) => {
		const variantUrl = `${origin}${buildVariantPdpPath(product, variant)}`;
		const gradeLabel = gradeLabelFor(variant.gradeSlug, gradeLabels);
		const itemCondition = SCHEMA_ITEM_CONDITION[resolveGradeCondition(variant.gradeSlug, gradeLabel)];
		const properties: JsonLdNode = {};
		const additionalProperty: JsonLdNode[] = [];
		const labels: string[] = [];
		for (const attributeSlug of Object.keys(variant.attributes ?? {})) {
			const label = variantAttributeLabel(variant, attributeSlug, attributes);
			if (!label) continue;
			labels.push(label);
			const property = VARIES_BY_PROPERTY[attributeSlug.toLowerCase()];
			if (property) {
				properties[property] = label;
			} else {
				const descriptor = attributes?.find((row) => row.slug === attributeSlug);
				additionalProperty.push({ "@type": "PropertyValue", name: descriptor?.label ?? humanizeSlug(attributeSlug), value: label });
			}
		}
		const detail = [gradeLabel, ...labels.slice(0, 3)].join(", ");
		return compact({
			"@type": "Product",
			"@id": `${variantUrl}#variant`,
			sku: variant.id,
			name: `${baseName} (${detail})`,
			url: variantUrl,
			image: images[0],
			brand: brandLd,
			itemCondition,
			...properties,
			additionalProperty: additionalProperty.length > 0 ? additionalProperty : undefined,
			offers: compact({
				"@type": "Offer",
				url: variantUrl,
				price: variant.priceRupees,
				priceCurrency: currency,
				priceValidUntil,
				availability: isVariantInStock(variant) ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
				itemCondition,
				seller: { "@id": site.organization },
				shippingDetails: shippingDetailsNode(variant.priceRupees, merchant, currency, country),
				hasMerchantReturnPolicy: merchantReturnPolicyNode(merchant?.moneybackDays, country),
			}),
		});
	});

	const prices = schemaVariants.map((variant) => variant.priceRupees).filter((price) => price > 0);
	const aggregateOffer =
		prices.length > 0
			? {
					"@type": "AggregateOffer",
					priceCurrency: currency,
					lowPrice: Math.min(...prices),
					highPrice: Math.max(...prices),
					offerCount: schemaVariants.length,
					availability: inStock.length > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
					url: input.canonicalUrl,
				}
			: undefined;

	return compact({
		"@type": "ProductGroup",
		"@id": ids.product,
		productGroupID: product.id,
		name: baseName,
		description: nonEmpty(input.description),
		url: input.canonicalUrl,
		image: images,
		brand: brandLd,
		category: nonEmpty(input.categoryLabel),
		mainEntityOfPage: { "@id": ids.webpage },
		variesBy: variesBy.size > 0 ? Array.from(variesBy) : undefined,
		offers: aggregateOffer,
		aggregateRating: aggregateRatingNode(input.rating),
		review: input.rating && input.rating.count >= 1 ? (input.reviews ?? []).map(reviewNode).filter((node): node is JsonLdNode => node !== null) : undefined,
		hasVariant,
	});
}
