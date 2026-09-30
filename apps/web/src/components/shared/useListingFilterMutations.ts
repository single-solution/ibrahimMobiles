"use client";

import { useCallback, useMemo } from "react";

import { attributeSlugsToClearOnFilterChange } from "@store/shared";

import { FILTER_PARAM_KEYS } from "@/lib/core/filterParams";
import { useFilterParams } from "@/lib/core/useFilterParams";
import { useAttributesForCategory } from "@/lib/core/storefrontReferenceContext";

/**
 * Returns a mutator that deletes the `attr.*` params that depend on the
 * changed axis (brand, grade, or an attribute slug) — conditional attribute
 * visibility means a stale dependent selection would hide every product.
 */
export function useClearDependentAttributes(categorySlug?: string) {
	const categoryAttributes = useAttributesForCategory(categorySlug ?? "");
	const attributeNodes = useMemo(
		() =>
			categoryAttributes.map((attribute) => ({
				slug: attribute.slug,
				label: attribute.label,
				visibility: attribute.visibility ?? { type: "always" as const },
			})),
		[categoryAttributes],
	);

	return useCallback(
		(next: URLSearchParams, changed: "brand" | "grade" | string) => {
			for (const slug of attributeSlugsToClearOnFilterChange(attributeNodes, changed)) {
				next.delete(`attr.${slug}`);
			}
		},
		[attributeNodes],
	);
}

/** Remove one value from a multi URL param; clears dependent attribute filters when needed. */
export function useListingFilterMutations(categorySlug?: string) {
	const filterApi = useFilterParams();
	const clearDependentAttributes = useClearDependentAttributes(categorySlug);

	const removeFromMulti = useCallback(
		(paramKey: string, value: string) => {
			const next = new URLSearchParams(filterApi.params.toString());
			const current = filterApi.getMulti(paramKey);
			const set = new Set(current);
			set.delete(value);
			const nextValues = Array.from(set);
			if (nextValues.length === 0) {
				next.delete(paramKey);
			} else {
				next.set(paramKey, nextValues.join(","));
			}
			if (paramKey === FILTER_PARAM_KEYS.brands) {
				clearDependentAttributes(next, "brand");
			} else if (paramKey === FILTER_PARAM_KEYS.grades) {
				clearDependentAttributes(next, "grade");
			} else if (paramKey.startsWith("attr.")) {
				clearDependentAttributes(next, paramKey.slice(5));
			}
			filterApi.replaceParams(next);
		},
		[clearDependentAttributes, filterApi],
	);

	const clearPrice = useCallback(() => {
		const next = new URLSearchParams(filterApi.params.toString());
		next.delete(FILTER_PARAM_KEYS.minPrice);
		next.delete(FILTER_PARAM_KEYS.maxPrice);
		filterApi.replaceParams(next);
	}, [filterApi]);

	const clearAll = filterApi.clearAll;

	return { removeFromMulti, clearPrice, clearAll, params: filterApi.params };
}
