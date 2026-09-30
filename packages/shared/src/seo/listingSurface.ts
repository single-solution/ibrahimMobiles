/**
 * Listing URL → SEO classification for `/<category>?…` pages.
 *
 * Indexable shapes (self-canonical, in the sitemap when eligible):
 *   /<category>                          category landing
 *   /<category>?brand=x                  brand surface     ("Apple Mobiles price in Pakistan")
 *   /<category>?grade=y                  grade surface     ("Grade A Mobiles")
 *   /<category>?brand=x&grade=y          intent surface    (stored `SeoSurface` copy)
 *   any of the above + &page=N (N ≥ 2)   paginated series  (self-canonical incl. `page`)
 *
 * Everything else (multi-value, price range, stock, sort, search, attribute
 * filters, unknown params) is `filtered`: `noindex,follow`, canonical →
 * the closest indexable base.
 */

import { formatCurrencyAmount } from "../storeLocale";
import { truncateSerpDescription, truncateSerpTitle } from "./productSeoFacts";
import { storeCountryName } from "./seoLocale";

export type ListingSurfaceKind = "category" | "brand" | "grade" | "brandGrade" | "filtered";

export interface ListingSurface {
	kind: ListingSurfaceKind;
	categorySlug: string;
	brandSlug?: string;
	gradeSlug?: string;
	/** 1-based; > 1 only for paginated indexable shapes. */
	page: number;
}

const SURFACE_KEYS = new Set(["brand", "grade", "page"]);
/** Params that never change the document (tracking / share ids) — ignored for classification. */
const IGNORED_KEYS = new Set(["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid", "ttclid", "msclkid", "ref"]);

function readValues(source: Record<string, string | string[] | undefined>, key: string): string[] {
	const raw = source[key];
	if (raw === undefined) return [];
	const values = Array.isArray(raw) ? raw : [raw];
	return values
		.flatMap((entry) => entry.split(","))
		.map((part) => part.trim())
		.filter(Boolean);
}

function parsePage(values: string[]): number | null {
	if (values.length === 0) return 1;
	if (values.length > 1 || !/^\d{1,5}$/.test(values[0]!)) return null;
	const page = Number(values[0]);
	return page >= 1 ? page : null;
}

/** Classify a category listing request (see module doc). */
export function classifyListingSurface(rawSearchParams: Record<string, string | string[] | undefined>, categorySlug: string): ListingSurface {
	const filtered: ListingSurface = { kind: "filtered", categorySlug, page: 1 };
	for (const [key, value] of Object.entries(rawSearchParams)) {
		if (value === undefined || IGNORED_KEYS.has(key)) continue;
		if (!SURFACE_KEYS.has(key)) return filtered;
	}
	const brands = readValues(rawSearchParams, "brand");
	const grades = readValues(rawSearchParams, "grade");
	const page = parsePage(readValues(rawSearchParams, "page"));
	if (page === null || brands.length > 1 || grades.length > 1) {
		return filtered;
	}
	const brandSlug = brands[0]?.toLowerCase();
	const gradeSlug = grades[0]?.toLowerCase();
	if (brandSlug && gradeSlug) return { kind: "brandGrade", categorySlug, brandSlug, gradeSlug, page };
	if (brandSlug) return { kind: "brand", categorySlug, brandSlug, page };
	if (gradeSlug) return { kind: "grade", categorySlug, gradeSlug, page };
	return { kind: "category", categorySlug, page };
}

/** Canonical query in fixed order (`brand`, `grade`, `page`), `""` for the bare category. */
export function buildListingCanonicalQuery(input: { brandSlug?: string; gradeSlug?: string; page?: number }): string {
	const params = new URLSearchParams();
	if (input.brandSlug) params.set("brand", input.brandSlug);
	if (input.gradeSlug) params.set("grade", input.gradeSlug);
	if (input.page && input.page > 1) params.set("page", String(Math.floor(input.page)));
	const query = params.toString();
	return query ? `?${query}` : "";
}

export function buildListingCanonicalPath(surface: { categorySlug: string; brandSlug?: string; gradeSlug?: string; page?: number }): string {
	return `/${surface.categorySlug}${buildListingCanonicalQuery(surface)}`;
}

/** Suffix that keeps paginated titles/descriptions unique. */
export function paginationSuffix(page: number): string {
	return page > 1 ? ` — Page ${page}` : "";
}

/** Insert " — Page N" before the " | Store" tail so the brand stays last. */
export function withPageInTitle(title: string, page: number): string {
	if (page <= 1) return title;
	const suffix = paginationSuffix(page);
	const pipe = title.lastIndexOf(" | ");
	return pipe > 0 ? `${title.slice(0, pipe)}${suffix}${title.slice(pipe)}` : `${title}${suffix}`;
}

export function withPageInDescription(description: string, page: number): string {
	if (page <= 1) return description;
	return truncateSerpDescription(`Page ${page}. ${description}`);
}

/* ─────────────────────────── Facet surface copy ─────────────────────────── */

export interface FacetSurfaceStats {
	productCount: number;
	inStockVariantCount: number;
	minPriceRupees?: number;
	maxPriceRupees?: number;
}

/** Same bar as brand+grade intent surfaces: ≥ 2 products and ≥ 3 in-stock variants. */
export const FACET_SURFACE_ELIGIBILITY = { minProducts: 2, minInStockVariants: 3 } as const;

export function passesFacetSurfaceEligibility(stats: FacetSurfaceStats | null | undefined): boolean {
	return Boolean(stats && stats.productCount >= FACET_SURFACE_ELIGIBILITY.minProducts && stats.inStockVariantCount >= FACET_SURFACE_ELIGIBILITY.minInStockVariants);
}

function priceSentence(stats: FacetSurfaceStats): string {
	const { minPriceRupees: min, maxPriceRupees: max } = stats;
	if (typeof min !== "number" || min <= 0) return "";
	if (typeof max === "number" && max > min) return `Prices from ${formatCurrencyAmount(min)} to ${formatCurrencyAmount(max)}.`;
	return `Prices from ${formatCurrencyAmount(min)}.`;
}

export interface BrandSurfaceCopyInput {
	brandName: string;
	categoryLabel: string;
	storeName: string;
	stats: FacetSurfaceStats;
	country?: string;
}

export function buildBrandSurfaceCopy(input: BrandSurfaceCopyInput): { title: string; description: string; headline: string; intro: string } {
	const country = storeCountryName(input.country);
	const { brandName, categoryLabel, storeName, stats } = input;
	const headline = `${brandName} ${categoryLabel}`;
	const price = priceSentence(stats);
	const models = `${stats.productCount} ${stats.productCount === 1 ? "model" : "models"}`;
	return {
		title: truncateSerpTitle(`${brandName} ${categoryLabel} Price in ${country} | ${storeName}`),
		description: truncateSerpDescription(
			`Shop ${brandName} ${categoryLabel.toLowerCase()} at ${storeName}: ${models}, ${stats.inStockVariantCount} in-stock options. ${price} Graded, inspected, with warranty and delivery across ${country}.`.replace(
				/\s+/g,
				" ",
			),
		),
		headline,
		intro:
			`Browse ${models} of ${brandName} ${categoryLabel.toLowerCase()} in stock at ${storeName}. ${price} Every unit is inspected and graded before listing, so the condition you pick is the condition you get.`
				.replace(/\s+/g, " ")
				.trim(),
	};
}

export interface GradeSurfaceCopyInput {
	gradeLabel: string;
	gradeNotes?: string;
	categoryLabel: string;
	storeName: string;
	stats: FacetSurfaceStats;
	country?: string;
}

export function buildGradeSurfaceCopy(input: GradeSurfaceCopyInput): { title: string; description: string; headline: string; intro: string } {
	const country = storeCountryName(input.country);
	const { gradeLabel, categoryLabel, storeName, stats } = input;
	const notes = input.gradeNotes?.trim().replace(/\s+/g, " ") ?? "";
	const price = priceSentence(stats);
	const headline = `${gradeLabel} ${categoryLabel}`;
	return {
		title: truncateSerpTitle(`${gradeLabel} ${categoryLabel} in ${country} | ${storeName}`),
		description: truncateSerpDescription(
			`${stats.productCount} ${categoryLabel.toLowerCase()} models in ${gradeLabel} condition at ${storeName}. ${price} ${notes || "Inspected and graded, with warranty."}`.replace(
				/\s+/g,
				" ",
			),
		),
		headline,
		intro:
			`${notes ? `${notes} ` : ""}Shop ${stats.productCount} ${categoryLabel.toLowerCase()} ${stats.productCount === 1 ? "model" : "models"} currently graded ${gradeLabel} at ${storeName}. ${price}`
				.replace(/\s+/g, " ")
				.trim(),
	};
}

/**
 * Pad a too-short meta description (< 120 chars) with extra factual
 * sentences until it lands in the 120–160 SERP window. Never invents facts —
 * callers pass only true sentences.
 */
export function fitMetaDescription(primary: string, extras: ReadonlyArray<string>): string {
	let out = primary.replace(/\s+/g, " ").trim();
	for (const extra of extras) {
		if (out.length >= 120) break;
		const sentence = extra.replace(/\s+/g, " ").trim();
		if (!sentence || out.toLowerCase().includes(sentence.toLowerCase())) continue;
		const candidate = out ? `${out.replace(/[.\s]*$/, ".")} ${sentence}` : sentence;
		if (candidate.length <= 160) {
			out = candidate;
		}
	}
	return truncateSerpDescription(out);
}
