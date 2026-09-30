/**
 * Canonical "listing identity" key shared by server pages and client hooks.
 *
 * The category listing's first page is statically rendered (ISR) without
 * reading `searchParams`; filter changes are resolved client-side through
 * `/api/products` + `/api/facets`. Server and client both compute this key —
 * the server for the data it seeded (`initialQuery` / `initialFacetsQuery`),
 * the client from the live URL — and the client only fetches when they differ.
 *
 * Only filter-relevant params participate, so `utm_*`, `fbclid`, `gclid` etc.
 * never trigger a refetch or fragment the CDN cache key.
 *
 * Plain module (no "use client") so server components can call it too.
 */

import { ATTRIBUTE_PARAM_PREFIX, FILTER_PARAM_KEYS } from "@/lib/core/filterParams";

type ParamSource = URLSearchParams | Record<string, string | string[] | undefined>;

const LISTING_PARAM_KEYS: ReadonlySet<string> = new Set([
	FILTER_PARAM_KEYS.brands,
	FILTER_PARAM_KEYS.grades,
	FILTER_PARAM_KEYS.minPrice,
	FILTER_PARAM_KEYS.maxPrice,
	FILTER_PARAM_KEYS.inStock,
	FILTER_PARAM_KEYS.sort,
	FILTER_PARAM_KEYS.search,
]);

function isListingParam(key: string, includeSort: boolean): boolean {
	if (key === FILTER_PARAM_KEYS.sort) {
		return includeSort;
	}
	return LISTING_PARAM_KEYS.has(key) || key.startsWith(ATTRIBUTE_PARAM_PREFIX);
}

function toSearchParams(source: ParamSource): URLSearchParams {
	if (source instanceof URLSearchParams) {
		return source;
	}
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(source)) {
		if (Array.isArray(value)) {
			for (const entry of value) params.append(key, entry);
		} else if (typeof value === "string") {
			params.append(key, value);
		}
	}
	return params;
}

/**
 * Filter-only params (never `page`) merged with the surface's fixed
 * `extra` params (e.g. `{ category }`), sorted for a stable identity.
 */
export function listingFilterParams(source: ParamSource, extra: Record<string, string> = {}, options: { includeSort?: boolean } = {}): URLSearchParams {
	const includeSort = options.includeSort ?? true;
	const input = toSearchParams(source);
	const params = new URLSearchParams();
	for (const [key, value] of input) {
		if (isListingParam(key, includeSort)) {
			params.append(key, value);
		}
	}
	for (const [key, value] of Object.entries(extra)) {
		params.set(key, value);
	}
	params.sort();
	return params;
}

/** Listing identity for product feeds (filters + sort, no page). */
export function listingFilterKey(source: ParamSource, extra: Record<string, string> = {}): string {
	return listingFilterParams(source, extra).toString();
}

/** Identity for attribute facets (filters only — sort/page don't change facets). */
export function facetsFilterKey(categorySlug: string, source: ParamSource): string {
	return listingFilterParams(source, { category: categorySlug }, { includeSort: false }).toString();
}

/** True when the URL carries any param that changes the product listing. */
export function hasListingFilterParams(source: ParamSource): boolean {
	return listingFilterParams(source).toString().length > 0;
}
