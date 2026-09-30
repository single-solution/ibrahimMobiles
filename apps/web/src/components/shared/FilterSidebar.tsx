"use client";

import { useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";

import { classNames, type Brand } from "@store/shared";
import type { AttributeFacet } from "@/lib/core/facets";

import { Button } from "@store/ui";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { useFilterParams } from "@/lib/core/useFilterParams";

import { countActiveFilters } from "./filterParamCounts";
import { FilterPanel } from "./FilterPanel";

/*
 * Public entry for the listing filter UI. The implementation is split into
 * cohesive modules; everything callers used to import from here is
 * re-exported so import sites stay unchanged:
 *   - FilterPanel.tsx            — the grade / brand / attribute / price panel
 *   - filterPanelParts.tsx       — FilterGroup, AttributeFacetGroups, PriceInput
 *   - useAttributeFacets.ts      — facets hook + shared (globalThis) facets store
 *   - useListingFilterMutations.ts — chip removal / dependent-attribute clearing
 *   - filterParamCounts.ts       — pure URL-param counters
 */
export { FilterPanel, type FilterPanelProps, type FilterPanelSection } from "./FilterPanel";
export { useAttributeFacets } from "./useAttributeFacets";
export { useListingFilterMutations } from "./useListingFilterMutations";
export { countActiveAttributeFilters, countActiveFilters, countMultiParam, isPriceFilterActive, shouldShowMoreAttributeFilters } from "./filterParamCounts";

/**
 * Filter sidebar — grade, brand, and attribute facets. Sort UI removed; server defaults to newest.
 */

interface FilterSidebarProps {
	/** Active category slug — drives which grades render. `undefined` = all. */
	categorySlug?: string;
	/** Live brand list from the DB, with product counts. */
	brands?: Brand[];
	/** Product counts per grade slug for the active category. */
	gradeCounts?: Record<string, number>;
	/** Server-rendered facets for the current URL (avoids empty first paint). */
	initialFacets?: AttributeFacet[];
	/**
	 * `facetsFilterKey` the server computed `initialFacets` for. When the live
	 * URL matches it, no `/api/facets` request is made. Omit = always fetch.
	 */
	initialFacetsQuery?: string;
}

export type ShopFilterDataProps = Pick<FilterSidebarProps, "categorySlug" | "brands" | "gradeCounts" | "initialFacets" | "initialFacetsQuery">;

export function FilterSidebar({ categorySlug, brands = [], gradeCounts = {}, initialFacets = [], initialFacetsQuery }: FilterSidebarProps) {
	const [isMobileOpen, setIsMobileOpen] = useState(false);
	const filterApi = useFilterParams();
	const activeFilterCount = countActiveFilters(filterApi.params);

	return (
		<>
			<div className="flex-1 md:hidden">
				<button
					type="button"
					onClick={() => setIsMobileOpen(true)}
					className={classNames(
						"flex h-9 w-full items-center justify-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors active:bg-[var(--color-canvas-deep)]",
						activeFilterCount > 0
							? "border-[var(--color-accent-400)]/70 bg-[var(--color-accent-50)]/90 text-[var(--color-accent-900)]"
							: "border-[var(--color-ink-200)] bg-[var(--color-surface)] text-[var(--color-ink-800)]",
					)}
				>
					<SlidersHorizontal size={13} />
					Filters
					{activeFilterCount > 0 && (
						<span className="ml-0.5 grid size-4 place-items-center rounded-full bg-[var(--color-accent-500)] text-[10px] font-bold text-[var(--color-ink-900)]">
							{activeFilterCount}
						</span>
					)}
					<ChevronDown
						size={12}
						aria-hidden
						className={classNames(
							"shrink-0 text-[var(--color-ink-500)] transition-transform duration-[var(--motion-slow)] ease-[var(--ease-out-quart)]",
							isMobileOpen && "rotate-180",
						)}
					/>
				</button>
			</div>

			<aside className="hidden md:sticky md:top-[calc(var(--desktop-header-h)+24px)] md:block md:h-[calc(100dvh-var(--desktop-header-h)-48px)]">
				<FilterPanel categorySlug={categorySlug} brands={brands} gradeCounts={gradeCounts} initialFacets={initialFacets} initialFacetsQuery={initialFacetsQuery} />
			</aside>

			<BottomSheet
				isOpen={isMobileOpen}
				onClose={() => setIsMobileOpen(false)}
				title="Filter & sort"
				description="Narrow down by grade, brand and price."
				height="lg"
				footer={
					<div className="flex gap-2">
						<Button
							variant="ghost"
							size="md"
							className="flex-1"
							onClick={() => {
								filterApi.clearAll();
							}}
						>
							Clear all
						</Button>
						<Button variant="primary" size="md" className="flex-[2]" onClick={() => setIsMobileOpen(false)}>
							Show results
						</Button>
					</div>
				}
			>
				<FilterPanel categorySlug={categorySlug} brands={brands} gradeCounts={gradeCounts} initialFacets={initialFacets} initialFacetsQuery={initialFacetsQuery} isMobile />
			</BottomSheet>
		</>
	);
}
