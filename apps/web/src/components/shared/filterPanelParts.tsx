"use client";

import { classNames } from "@store/shared";
import type { AttributeFacet } from "@/lib/core/facets";

import { FilterCheckboxList } from "@/components/shared/FilterCheckboxList";
import { Input } from "@/components/ui/Input";

import { useAttributeFacets } from "./useAttributeFacets";

interface AttributeFacetGroupsProps {
	categorySlug: string;
	initialFacets: AttributeFacet[];
	initialFacetsQuery?: string;
	filterParams: URLSearchParams;
	getMulti: (key: string) => string[];
	onToggleAttribute: (attributeSlug: string, value: string) => void;
	hideDividers?: boolean;
	/** When set, render only this attribute slug (per-axis dropdown). */
	onlySlug?: string;
	compact?: boolean;
	groupLayout?: "stack" | "grid";
}

/** Remount when category/filters change so facet state resets without sync effects. */
export function AttributeFacetGroups({
	categorySlug,
	initialFacets,
	initialFacetsQuery,
	filterParams,
	getMulti,
	onToggleAttribute,
	hideDividers = false,
	onlySlug,
	compact = false,
	groupLayout = "stack",
}: AttributeFacetGroupsProps) {
	const { facets, facetsLoading, facetsError, retryFacets } = useAttributeFacets(categorySlug, filterParams, initialFacets, initialFacetsQuery);

	const facetsErrorNotice = facetsError ? (
		<p role="status" className="max-w-prose px-2 text-[12px] leading-snug text-[var(--color-ink-500)]">
			Couldn&rsquo;t refresh filter options.{" "}
			<button type="button" onClick={retryFacets} className="tap focus-ring rounded-[var(--radius-sm)] font-semibold text-[var(--color-accent-800)] underline underline-offset-2">
				Try again
			</button>
		</p>
	) : null;

	if (facetsError && facets.length === 0) {
		return facetsErrorNotice;
	}

	if (!facetsLoading && facets.length === 0) {
		return (
			<p className="max-w-prose px-2 text-[12px] leading-snug text-[var(--color-ink-500)]">
				No more products match your selection. Adjust or clear filters to see attribute options.
			</p>
		);
	}

	const visibleFacets = onlySlug ? facets.filter((facet) => facet.slug === onlySlug) : facets;

	const renderFacetGroup = (facet: (typeof visibleFacets)[number]) => {
		const selectedValues = getMulti(`attr.${facet.slug}`);
		return (
			<FilterGroup title={onlySlug ? undefined : facet.label}>
				{facetsLoading && facet.options.length === 0 ? (
					<p className="px-2 text-[12px] text-[var(--color-ink-500)]">Loading options…</p>
				) : facet.options.length === 0 ? (
					<p className="px-2 text-[12px] text-[var(--color-ink-500)]">No values in current results.</p>
				) : (
					<FilterCheckboxList
						options={facet.options.map((option) => ({
							value: option.value,
							label: option.label,
							count: option.count,
						}))}
						selected={selectedValues}
						onToggle={(value) => onToggleAttribute(facet.slug, value)}
						compact={compact}
					/>
				)}
			</FilterGroup>
		);
	};

	if (groupLayout === "grid") {
		return (
			<div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
				{facetsErrorNotice ? <div className="col-span-full">{facetsErrorNotice}</div> : null}
				{visibleFacets.map((facet) => (
					<div key={facet.slug} className="min-w-0">
						{renderFacetGroup(facet)}
					</div>
				))}
			</div>
		);
	}

	return (
		<>
			{facetsErrorNotice}
			{visibleFacets.map((facet, attributeIndex) => {
				return (
					<div key={facet.slug}>
						{renderFacetGroup(facet)}
						{!hideDividers && attributeIndex < visibleFacets.length - 1 ? <FilterDivider /> : null}
					</div>
				);
			})}
		</>
	);
}

interface FilterGroupProps {
	title?: string;
	children: React.ReactNode;
	/** Desktop-only scroll reveal. Off on mobile, where `sheet-stagger` drives entrance. */
	reveal?: boolean;
}

export function FilterGroup({ title, children, reveal = false }: FilterGroupProps) {
	return (
		<div className={classNames("space-y-3", reveal && "reveal")}>
			{title ? <h3 className="px-1 text-[12.5px] font-bold tracking-wide text-[var(--color-ink-900)]">{title}</h3> : null}
			{children}
		</div>
	);
}

export function FilterDivider() {
	return <div className="h-px bg-[var(--color-ink-100)]" />;
}

interface PriceInputProps {
	value: string;
	onChange: (next: string) => void;
	placeholder: string;
	ariaLabel: string;
}

export function PriceInput({ value, onChange, placeholder, ariaLabel }: PriceInputProps) {
	return (
		<div className="min-w-0 flex-1">
			<Input
				type="number"
				inputMode="numeric"
				min={0}
				value={value}
				aria-label={ariaLabel}
				placeholder={placeholder}
				onChange={(event) => onChange(event.target.value.replace(/[^0-9]/g, ""))}
				inputSize="sm"
			/>
		</div>
	);
}
