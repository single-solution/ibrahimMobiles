import type { FilterOption } from "@/components/ui/FilterDropdown";

export type ProductPanel = "details" | "variants" | "seo";

export function parseProductPanel(value: string | null): ProductPanel | null {
	if (value === "details" || value === "variants" || value === "seo") {
		return value;
	}
	if (value === "edit") {
		return "details";
	}
	return null;
}

export type StockFilter = "all" | "no_variants" | "all_out_of_stock" | "partial_stock" | "fully_stocked";
export type StatusFilter = "all" | "active" | "disabled";
export type FeaturedFilter = "all" | "yes" | "no";
export type PhotosFilter = "all" | "with" | "without";

export interface ProductFilters {
	brands: string[];
	grades: string[];
	stock: StockFilter;
	status: StatusFilter;
	featured: FeaturedFilter;
	photos: PhotosFilter;
}

export const DEFAULT_FILTERS: ProductFilters = {
	brands: [],
	grades: [],
	stock: "all",
	status: "all",
	featured: "all",
	photos: "all",
};

export const STOCK_OPTIONS: FilterOption[] = [
	{ value: "no_variants", label: "No variants" },
	{ value: "all_out_of_stock", label: "All out of stock" },
	{ value: "partial_stock", label: "Partial stock" },
	{ value: "fully_stocked", label: "Fully stocked" },
];

export const STATUS_OPTIONS: FilterOption[] = [
	{ value: "active", label: "Live on storefront" },
	{ value: "disabled", label: "Disabled" },
];

export const FEATURED_OPTIONS: FilterOption[] = [
	{ value: "yes", label: "Featured" },
	{ value: "no", label: "Not featured" },
];

export const PHOTOS_OPTIONS: FilterOption[] = [
	{ value: "with", label: "Has photos" },
	{ value: "without", label: "Missing photos" },
];

const STOCK_VALUES = new Set<StockFilter>(["no_variants", "all_out_of_stock", "partial_stock", "fully_stocked"]);

function asStockFilter(value: string | null): StockFilter {
	return value && STOCK_VALUES.has(value as StockFilter) ? (value as StockFilter) : "all";
}

function asStatusFilter(value: string | null): StatusFilter {
	return value === "active" || value === "disabled" ? value : "all";
}

function asFeaturedFilter(value: string | null): FeaturedFilter {
	return value === "yes" || value === "no" ? value : "all";
}

function asPhotosFilter(value: string | null): PhotosFilter {
	return value === "with" || value === "without" ? value : "all";
}

function parseCsv(value: string | null): string[] {
	if (!value) return [];
	return value
		.split(",")
		.map((entry) => entry.trim())
		.filter(Boolean);
}

/** Read every filter dimension out of the URL in one pass. */
export function readFiltersFromUrl(searchParams: URLSearchParams): ProductFilters {
	return {
		brands: parseCsv(searchParams.get("brand")),
		grades: parseCsv(searchParams.get("grade")),
		stock: asStockFilter(searchParams.get("stock")),
		status: asStatusFilter(searchParams.get("status")),
		featured: asFeaturedFilter(searchParams.get("featured")),
		photos: asPhotosFilter(searchParams.get("photos")),
	};
}

export function filtersEqual(left: ProductFilters, right: ProductFilters): boolean {
	if (left.stock !== right.stock || left.status !== right.status || left.featured !== right.featured || left.photos !== right.photos) {
		return false;
	}
	if (left.brands.length !== right.brands.length) return false;
	if (left.grades.length !== right.grades.length) return false;
	for (let index = 0; index < left.brands.length; index += 1) {
		if (left.brands[index] !== right.brands[index]) return false;
	}
	for (let index = 0; index < left.grades.length; index += 1) {
		if (left.grades[index] !== right.grades[index]) return false;
	}
	return true;
}

export function hasActiveFilters(filters: ProductFilters): boolean {
	return filters.stock !== "all" || filters.status !== "all" || filters.featured !== "all" || filters.photos !== "all" || filters.brands.length > 0 || filters.grades.length > 0;
}

/** URL patch for a filter set (defaults drop out of the URL). */
export function filtersToUrlPatch(filters: ProductFilters): Record<string, string | null> {
	return {
		brand: filters.brands.length > 0 ? filters.brands.join(",") : null,
		grade: filters.grades.length > 0 ? filters.grades.join(",") : null,
		stock: filters.stock === "all" ? null : filters.stock,
		status: filters.status === "all" ? null : filters.status,
		featured: filters.featured === "all" ? null : filters.featured,
		photos: filters.photos === "all" ? null : filters.photos,
	};
}

export function matchesQuery(haystack: string, query: string): boolean {
	const needle = query.trim().toLowerCase();
	if (!needle) return true;
	return haystack.toLowerCase().includes(needle);
}
