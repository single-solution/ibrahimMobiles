"use client";

import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";

import {
	FEATURED_OPTIONS,
	PHOTOS_OPTIONS,
	STATUS_OPTIONS,
	STOCK_OPTIONS,
	type FeaturedFilter,
	type PhotosFilter,
	type ProductFilters,
	type StatusFilter,
	type StockFilter,
} from "./productsCatalogFilters";

interface ProductsFilterBarProps {
	filters: ProductFilters;
	brandOptions: FilterOption[];
	gradeOptions: FilterOption[];
	filtersActive: boolean;
	onChange: (patch: Partial<ProductFilters>) => void;
	onClear: () => void;
}

export function ProductsFilterBar({ filters, brandOptions, gradeOptions, filtersActive, onChange, onClear }: ProductsFilterBarProps) {
	return (
		<>
			<FilterDropdown label="Brand" options={brandOptions} selected={filters.brands} onChange={(brands) => onChange({ brands })} />
			<FilterDropdown label="Grade" options={gradeOptions} selected={filters.grades} onChange={(grades) => onChange({ grades })} />
			<FilterDropdown
				label="Stock"
				single
				options={STOCK_OPTIONS}
				selected={filters.stock === "all" ? [] : [filters.stock]}
				onChange={(values) =>
					onChange({
						stock: (values[0] as StockFilter | undefined) ?? "all",
					})
				}
			/>
			<FilterDropdown
				label="Status"
				single
				options={STATUS_OPTIONS}
				selected={filters.status === "all" ? [] : [filters.status]}
				onChange={(values) =>
					onChange({
						status: (values[0] as StatusFilter | undefined) ?? "all",
					})
				}
			/>
			<FilterDropdown
				label="Featured"
				single
				options={FEATURED_OPTIONS}
				selected={filters.featured === "all" ? [] : [filters.featured]}
				onChange={(values) =>
					onChange({
						featured: (values[0] as FeaturedFilter | undefined) ?? "all",
					})
				}
			/>
			<FilterDropdown
				label="Photos"
				single
				options={PHOTOS_OPTIONS}
				selected={filters.photos === "all" ? [] : [filters.photos]}
				onChange={(values) =>
					onChange({
						photos: (values[0] as PhotosFilter | undefined) ?? "all",
					})
				}
			/>
			{filtersActive ? (
				<button
					type="button"
					onClick={onClear}
					className="inline-flex items-center rounded-full px-2 py-1 text-[10px] font-semibold text-[var(--color-ink-500)] underline-offset-2 hover:text-[var(--color-ink-900)] hover:underline"
				>
					Clear filters
				</button>
			) : null}
		</>
	);
}
