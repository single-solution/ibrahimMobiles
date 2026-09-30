"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { AttributeFacet } from "@/lib/core/facets";
import { facetsFilterKey } from "@/lib/core/listingFilterKey";

/* ─── Shared facets store: one request per filter key across every panel ─── */

const FACETS_STORE_MAX_ENTRIES = 40;
/**
 * On `globalThis` (registered symbol) because Turbopack may inline this
 * module into several chunks — a module-level Map would be per-chunk.
 */
const FACETS_STORE_KEY = Symbol.for("storefront.facetsStore.v1");
const facetsStore: Map<string, Promise<AttributeFacet[]>> = (() => {
	if (typeof window === "undefined") {
		return new Map<string, Promise<AttributeFacet[]>>();
	}
	const holder = globalThis as typeof globalThis & { [FACETS_STORE_KEY]?: Map<string, Promise<AttributeFacet[]>> };
	holder[FACETS_STORE_KEY] ??= new Map();
	return holder[FACETS_STORE_KEY];
})();

function loadFacets(key: string): Promise<AttributeFacet[]> {
	const existing = facetsStore.get(key);
	if (existing) {
		return existing;
	}
	const request = fetch(`/api/facets?${key}`)
		.then(async (response) => {
			if (!response.ok) {
				throw new Error("Facets request failed");
			}
			const payload = (await response.json()) as { facets?: AttributeFacet[] };
			return payload.facets ?? [];
		})
		.catch((error: unknown) => {
			// Never cache failures — the next mount retries.
			facetsStore.delete(key);
			throw error;
		});
	facetsStore.set(key, request);
	if (facetsStore.size > FACETS_STORE_MAX_ENTRIES) {
		const oldest = facetsStore.keys().next().value;
		if (oldest !== undefined) facetsStore.delete(oldest);
	}
	return request;
}

/**
 * Live attribute facets for the active category + current URL filters.
 * Skips the network when the server already rendered facets for this exact
 * filter key (`initialFacetsQuery`), and dedupes concurrent/repeat requests
 * from the sidebar, dropdown panels and chips through `facetsStore`.
 */
export function useAttributeFacets(categorySlug: string, filterParams: URLSearchParams, initialFacets: AttributeFacet[], initialFacetsQuery?: string) {
	const key = useMemo(() => facetsFilterKey(categorySlug, filterParams), [categorySlug, filterParams]);
	const isSeeded = initialFacetsQuery !== undefined && key === initialFacetsQuery;
	const [result, setResult] = useState<{ key: string; facets: AttributeFacet[]; failed?: boolean } | null>(null);
	const [retryToken, setRetryToken] = useState(0);

	useEffect(() => {
		if (isSeeded) {
			if (!facetsStore.has(key)) {
				facetsStore.set(key, Promise.resolve(initialFacets));
			}
			return;
		}
		let cancelled = false;
		loadFacets(key)
			.then((facets) => {
				if (!cancelled) setResult({ key, facets });
			})
			.catch(() => {
				// Keep the last known facets on screen and flag the failure so the
				// panel can offer a retry instead of claiming nothing matches.
				if (!cancelled) setResult((previous) => ({ key, facets: previous?.facets ?? initialFacets, failed: true }));
			});
		return () => {
			cancelled = true;
		};
	}, [key, isSeeded, initialFacets, retryToken]);

	const retryFacets = useCallback(() => {
		setResult((previous) => (previous?.failed ? { ...previous, key: "", failed: false } : previous));
		setRetryToken((token) => token + 1);
	}, []);

	if (isSeeded) {
		return { facets: initialFacets, facetsLoading: false, facetsError: false, retryFacets };
	}
	const isCurrent = result?.key === key;
	return {
		facets: isCurrent ? result.facets : (result?.facets ?? initialFacets),
		facetsLoading: !isCurrent,
		facetsError: isCurrent && result.failed === true,
		retryFacets,
	};
}
