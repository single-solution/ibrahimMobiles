"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, X } from "lucide-react";

import { classNames, compareAlphabetically, type Brand, scheduleStateUpdate } from "@store/shared";
import type { AttributeFacet } from "@/lib/core/facets";

import { FilterCheckboxList } from "@/components/shared/FilterCheckboxList";
import { FILTER_PARAM_KEYS } from "@/lib/core/filterParams";
import { useFilterParams } from "@/lib/core/useFilterParams";
import { useNavigationTransition } from "@/lib/navigation/navigationProgress";
import { useGrades } from "@/lib/core/storefrontReferenceContext";

import { countActiveFilters, sameStringSet, splitCsvParam } from "./filterParamCounts";
import { AttributeFacetGroups, FilterDivider, FilterGroup, PriceInput } from "./filterPanelParts";
import { useClearDependentAttributes } from "./useListingFilterMutations";

export type FilterPanelSection = "grade" | "brand" | "attributes" | "price";

export interface FilterPanelProps {
	isMobile?: boolean;
	categorySlug?: string;
	brands: Brand[];
	gradeCounts: Record<string, number>;
	initialFacets: AttributeFacet[];
	initialFacetsQuery?: string;
	/** When set, only render these groups (used by shop filter dropdown rows). */
	sections?: FilterPanelSection[];
	/** Limits the attributes section to one facet axis (per-axis dropdowns). */
	attributeSlug?: string;
	/** Multi-column layout for attribute groups (More filters grid menu). */
	attributesLayout?: "stack" | "grid";
	/** `plain` drops the sticky sidebar chrome — for popover panels. */
	layout?: "sidebar" | "plain";
	showClearAll?: boolean;
}

export function FilterPanel({
	isMobile = false,
	categorySlug,
	brands,
	gradeCounts,
	initialFacets,
	initialFacetsQuery,
	sections,
	attributeSlug,
	attributesLayout = "stack",
	layout = "sidebar",
	showClearAll,
}: FilterPanelProps) {
	const activeSections = sections ?? (["grade", "brand", "attributes", "price"] as FilterPanelSection[]);
	const includeGrade = activeSections.includes("grade");
	const includeBrand = activeSections.includes("brand");
	const includeAttributes = activeSections.includes("attributes");
	const includePrice = activeSections.includes("price");
	const shouldShowClearAll = showClearAll ?? (!isMobile && layout === "sidebar");
	const isCompactPanel = layout === "plain";
	const filterApi = useFilterParams();
	const router = useRouter();
	const pathname = usePathname();
	const { startNavigation } = useNavigationTransition();
	const allGrades = useGrades();
	const clearDependentAttributes = useClearDependentAttributes(categorySlug);

	const facetFetchKey = `${categorySlug ?? ""}:${filterApi.params.toString()}`;

	// Raw URL strings — stable primitives we can use as effect deps without
	// triggering a re-fire on every render (which `filterApi.getMulti` would,
	// since it returns a fresh array each call).
	const urlGradesRaw = filterApi.params.get(FILTER_PARAM_KEYS.grades) ?? "";
	const urlBrandSlugsRaw = filterApi.params.get(FILTER_PARAM_KEYS.brands) ?? "";
	const minPriceParam = filterApi.getSingle(FILTER_PARAM_KEYS.minPrice) ?? "";
	const maxPriceParam = filterApi.getSingle(FILTER_PARAM_KEYS.maxPrice) ?? "";

	// Optimistic mirrors of the URL-driven selections so the checkbox flip is
	// immediate on tap. `router.replace` + RSC settle on their own time — when
	// the URL eventually catches up (or changes from a back/forward) the effect
	// below snaps the mirror back into sync.
	//
	// Effect deps are the RAW URL strings, NOT the parsed arrays. If we depended
	// on the parsed arrays (fresh on every render) the effect would fire after
	// every optimistic update and revert it.
	const [optimisticGrades, setOptimisticGrades] = useState(() => splitCsvParam(urlGradesRaw));
	const [optimisticBrandSlugs, setOptimisticBrandSlugs] = useState(() => splitCsvParam(urlBrandSlugsRaw));

	useEffect(() => {
		scheduleStateUpdate(() => setOptimisticGrades(splitCsvParam(urlGradesRaw)));
	}, [urlGradesRaw]);

	useEffect(() => {
		scheduleStateUpdate(() => setOptimisticBrandSlugs(splitCsvParam(urlBrandSlugsRaw)));
	}, [urlBrandSlugsRaw]);

	const grades = optimisticGrades;
	const brandSlugs = optimisticBrandSlugs;

	const [minPrice, setMinPrice] = useState(minPriceParam);
	const [maxPrice, setMaxPrice] = useState(maxPriceParam);

	const toggleBrand = useCallback(
		(slug: string) => {
			const set = new Set(optimisticBrandSlugs);
			if (set.has(slug)) {
				set.delete(slug);
			} else {
				set.add(slug);
			}
			const nextSlugs = Array.from(set);
			setOptimisticBrandSlugs(nextSlugs);

			const next = new URLSearchParams(filterApi.params.toString());
			if (nextSlugs.length === 0) {
				next.delete(FILTER_PARAM_KEYS.brands);
			} else {
				next.set(FILTER_PARAM_KEYS.brands, nextSlugs.join(","));
			}
			clearDependentAttributes(next, "brand");
			filterApi.replaceParams(next);
		},
		[clearDependentAttributes, filterApi, optimisticBrandSlugs],
	);

	const toggleGrade = useCallback(
		(slug: string) => {
			const set = new Set(optimisticGrades);
			if (set.has(slug)) {
				set.delete(slug);
			} else {
				set.add(slug);
			}
			const nextSlugs = Array.from(set);
			setOptimisticGrades(nextSlugs);

			const next = new URLSearchParams(filterApi.params.toString());
			if (nextSlugs.length === 0) {
				next.delete(FILTER_PARAM_KEYS.grades);
			} else {
				next.set(FILTER_PARAM_KEYS.grades, nextSlugs.join(","));
			}
			clearDependentAttributes(next, "grade");
			filterApi.replaceParams(next);
		},
		[clearDependentAttributes, filterApi, optimisticGrades],
	);

	// Optimistic per-attribute selections — keyed by attribute slug → array of
	// selected values. Same shape and update story as the grades/brands mirrors
	// above; the FilterCheckRow inside `AttributeFacetGroups` reads from this
	// override map so taps flip the check instantly.
	const [optimisticAttributes, setOptimisticAttributes] = useState<Record<string, string[]>>({});

	// Drop an attribute's optimistic override the moment the URL settles on the
	// same value. Deps: ONLY `filterApi.params` (the stable underlying signal)
	// — including `optimisticAttributes` would revert overrides mid-flight.
	const filterParams = filterApi.params;
	useEffect(() => {
		scheduleStateUpdate(() => {
			setOptimisticAttributes((prev) => {
				const overridden = Object.keys(prev);
				if (overridden.length === 0) return prev;
				let changed = false;
				const next: Record<string, string[]> = { ...prev };
				for (const slug of overridden) {
					const raw = filterParams.get(`attr.${slug}`) ?? "";
					const urlValues = splitCsvParam(raw);
					if (sameStringSet(urlValues, prev[slug] ?? [])) {
						delete next[slug];
						changed = true;
					}
				}
				return changed ? next : prev;
			});
		});
	}, [filterParams]);

	const toggleAttribute = useCallback(
		(attributeSlug: string, value: string) => {
			const paramKey = `attr.${attributeSlug}`;
			const current = optimisticAttributes[attributeSlug] ?? filterApi.getMulti(paramKey);
			const set = new Set(current);
			if (set.has(value)) {
				set.delete(value);
			} else {
				set.add(value);
			}
			const nextValues = Array.from(set);
			setOptimisticAttributes((prev) => ({ ...prev, [attributeSlug]: nextValues }));

			const next = new URLSearchParams(filterApi.params.toString());
			if (nextValues.length === 0) {
				next.delete(paramKey);
			} else {
				next.set(paramKey, nextValues.join(","));
			}
			clearDependentAttributes(next, attributeSlug);
			filterApi.replaceParams(next);
		},
		[clearDependentAttributes, filterApi, optimisticAttributes],
	);

	const visibleGrades = useMemo(() => {
		const selected = new Set(grades);
		const scoped = categorySlug ? allGrades.filter((descriptor) => descriptor.categorySlug === categorySlug) : allGrades;
		return [...scoped]
			.filter((descriptor) => (gradeCounts[descriptor.slug] ?? 0) > 0 || selected.has(descriptor.slug))
			.sort((left, right) => compareAlphabetically(left.label, right.label));
	}, [allGrades, categorySlug, gradeCounts, grades]);

	const sortedBrands = useMemo(() => {
		const selected = new Set(brandSlugs);
		return [...brands].filter((brand) => brand.productCount > 0 || selected.has(brand.slug)).sort((left, right) => compareAlphabetically(left.name, right.name));
	}, [brands, brandSlugs]);

	const applyPriceRange = () => {
		const next = new URLSearchParams(filterApi.params.toString());
		if (minPrice) {
			next.set(FILTER_PARAM_KEYS.minPrice, minPrice);
		} else {
			next.delete(FILTER_PARAM_KEYS.minPrice);
		}
		if (maxPrice) {
			next.set(FILTER_PARAM_KEYS.maxPrice, maxPrice);
		} else {
			next.delete(FILTER_PARAM_KEYS.maxPrice);
		}
		next.delete(FILTER_PARAM_KEYS.page);
		const queryString = next.toString();
		const url = queryString ? `${pathname}?${queryString}` : pathname;
		startNavigation(() => {
			router.replace(url, { scroll: false });
		});
	};

	const filterGroups = (
		<div className={isMobile ? "sheet-stagger space-y-6" : "space-y-3 p-0"}>
			{includeGrade ? (
				<>
					<FilterGroup title="Grade" reveal={!isMobile && layout === "sidebar"}>
						{visibleGrades.length === 0 ? (
							<p className="px-2 text-[12px] text-[var(--color-ink-500)]">No grades configured yet.</p>
						) : (
							<FilterCheckboxList
								options={visibleGrades.map((descriptor) => ({
									value: descriptor.slug,
									label: descriptor.label,
									count: gradeCounts[descriptor.slug],
								}))}
								selected={grades}
								onToggle={toggleGrade}
								compact={isCompactPanel}
							/>
						)}
					</FilterGroup>
					{(includeBrand || includeAttributes) && layout === "sidebar" ? <FilterDivider /> : null}
				</>
			) : null}

			{includeBrand ? (
				<>
					<FilterGroup title="Brand" reveal={!isMobile && layout === "sidebar"}>
						{sortedBrands.length === 0 ? (
							<p className="px-2 text-[12px] text-[var(--color-ink-500)]">No brands available yet.</p>
						) : (
							<FilterCheckboxList
								options={sortedBrands.map((brand) => ({
									value: brand.slug,
									label: brand.name,
									count: brand.productCount,
								}))}
								selected={brandSlugs}
								onToggle={toggleBrand}
								compact={isCompactPanel}
							/>
						)}
					</FilterGroup>
					{includeAttributes && layout === "sidebar" ? <FilterDivider /> : null}
				</>
			) : null}

			{includeAttributes && categorySlug ? (
				<div className={layout === "sidebar" && !isMobile ? "reveal" : undefined}>
					<AttributeFacetGroups
						key={facetFetchKey}
						categorySlug={categorySlug}
						initialFacets={initialFacets}
						initialFacetsQuery={initialFacetsQuery}
						filterParams={filterApi.params}
						getMulti={(key) => {
							const attrSlug = key.startsWith("attr.") ? key.slice(5) : null;
							if (attrSlug && optimisticAttributes[attrSlug]) {
								return optimisticAttributes[attrSlug];
							}
							return filterApi.getMulti(key);
						}}
						onToggleAttribute={toggleAttribute}
						hideDividers={layout === "plain" || attributesLayout === "grid"}
						onlySlug={attributeSlug}
						compact={isCompactPanel}
						groupLayout={attributesLayout}
					/>
				</div>
			) : null}

			{shouldShowClearAll && countActiveFilters(filterApi.params) > 0 ? (
				<div className="pt-1">
					<button
						type="button"
						onClick={() => filterApi.clearAll()}
						className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-2.5 text-[11px] font-medium text-[var(--color-ink-700)] hover:border-[var(--color-ink-300)]"
					>
						<X size={12} />
						Clear all filters
					</button>
				</div>
			) : null}
		</div>
	);

	const priceFooter = includePrice ? (
		<div className={isMobile ? "mt-6 border-t border-[var(--color-ink-100)] pt-4" : layout === "sidebar" ? "border-t border-[var(--color-ink-100)] p-2.5" : "pt-1"}>
			<FilterGroup title={layout === "plain" && !isMobile ? undefined : "Price"}>
				<div className="min-w-0 space-y-2">
					<div className="flex min-w-0 w-full items-center gap-2">
						<PriceInput value={minPrice} onChange={setMinPrice} placeholder="Min" ariaLabel="Minimum price in rupees" />
						<span aria-hidden className="text-[var(--color-ink-300)]">
							–
						</span>
						<PriceInput value={maxPrice} onChange={setMaxPrice} placeholder="Max" ariaLabel="Maximum price in rupees" />
					</div>
					<button
						type="button"
						onClick={applyPriceRange}
						className={classNames(
							"inline-flex w-full items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent-500)] font-medium text-[var(--color-ink-900)] transition-colors hover:bg-[var(--color-accent-600)]",
							isCompactPanel ? "h-8 text-[12px]" : "h-9 text-[13px]",
						)}
					>
						<Check size={isCompactPanel ? 12 : 14} strokeWidth={2.6} />
						Apply
					</button>
				</div>
			</FilterGroup>
		</div>
	) : null;

	if (isMobile) {
		return (
			<>
				{filterGroups}
				{priceFooter}
			</>
		);
	}

	if (layout === "plain") {
		return (
			<div className="space-y-3">
				{filterGroups}
				{priceFooter}
			</div>
		);
	}

	return (
		/* Concentric: inner FilterCheckRow --radius-md (8) sits ~10px
       from sidebar edge → outer 18 ≈ --radius-xl (20, within 2px). */
		<div className="flex h-full flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-accent-200)]/45 bg-[var(--color-surface)]">
			<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5 pb-3">
				<div className="reveal-stagger space-y-3">{filterGroups}</div>
			</div>
			{priceFooter ? <div className="shrink-0 bg-[var(--color-surface)]">{priceFooter}</div> : null}
		</div>
	);
}
