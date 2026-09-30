/**
 * Client-side "scroll to load more" state for the storefront product feeds.
 *
 * Seeded with the SSR first page so the initial paint is identical to the
 * server render (SEO + no loading flash), then appends subsequent pages from
 * `GET /api/products` on demand. The accumulated list is de-duped by product
 * id (offset pagination over a recently-updated sort can repeat an item if a
 * record shifts between fetches). The furthest loaded page is reflected into
 * the URL via `history.replaceState` so a scrolled position is shareable
 * without ever triggering a navigation (which would tear down the list and
 * the reveal animations).
 *
 * Static seeds: the category listing is ISR-rendered without reading
 * `searchParams`, so its seed is the *unfiltered* first page. Such callers
 * pass `initialQuery` (the params the seed was rendered for). Whenever the
 * live URL's listing identity differs from the seed's, page 1 is fetched
 * client-side from `/api/products` (CDN-cached) — filter toggles never cost
 * a server render. Callers that omit `initialQuery` keep the legacy
 * contract: the server re-renders the seed for every URL change.
 */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

import { FILTER_PARAM_KEYS } from "@/lib/core/filterParams";
import { listingFilterKey, listingFilterParams } from "@/lib/core/listingFilterKey";
import type { ProductPage } from "@/lib/core";
import type { Product } from "@store/shared";

interface UseInfiniteProductsArgs {
	/** SSR first page — the seed and the reset target on filter changes. */
	initial: ProductPage;
	/**
	 * Surface-specific query params the URL doesn't already carry (e.g.
	 * `{ category: slug }` for a category listing, `{ featured: "1" }` for
	 * deals). Merged on top of the live URL filter params for each fetch.
	 */
	apiParams: Record<string, string>;
	/**
	 * Query string the server rendered `initial` for (`""` for a static,
	 * unfiltered seed). Omit when the server always renders the live URL.
	 */
	initialQuery?: string;
}

interface UseInfiniteProductsResult {
	products: Product[];
	total: number;
	hasMore: boolean;
	isLoadingMore: boolean;
	hasError: boolean;
	/** True while a filter change is being resolved client-side (page 1). */
	isRefreshing: boolean;
	loadMore: () => void;
}

interface ListingState {
	/** Listing identity these products belong to. */
	key: string;
	products: Product[];
	page: number;
	pageCount: number;
	pageSize: number;
	total: number;
	hasError: boolean;
}

function listingFromPage(key: string, page: ProductPage): ListingState {
	return {
		key,
		products: page.products,
		page: page.page,
		pageCount: page.pageCount,
		pageSize: page.pageSize,
		total: page.total,
		hasError: false,
	};
}

export function useInfiniteProducts({ initial, apiParams, initialQuery }: UseInfiniteProductsArgs): UseInfiniteProductsResult {
	const searchParams = useSearchParams();
	const urlQuery = searchParams?.toString() ?? "";
	// Callers often pass a fresh `apiParams` object per render — key on its
	// serialized form so effects/callbacks don't churn.
	const apiQuery = new URLSearchParams(apiParams).toString();

	const filterKey = useMemo(() => listingFilterKey(new URLSearchParams(urlQuery), parseApiQuery(apiQuery)), [urlQuery, apiQuery]);
	const seedKey = useMemo(
		() => (initialQuery === undefined ? filterKey : listingFilterKey(new URLSearchParams(initialQuery), parseApiQuery(apiQuery))),
		[initialQuery, filterKey, apiQuery],
	);

	const [listing, setListing] = useState<ListingState>(() => listingFromPage(seedKey, initial));
	const [isLoadingMore, setIsLoadingMore] = useState(false);
	const [trackedKey, setTrackedKey] = useState(filterKey);
	const isLoadingRef = useRef(false);

	// Reset to the SSR seed when the listing identity changes back to (or, for
	// legacy callers, together with) the seed. Render-phase state sync is
	// React's blessed alternative to a reset effect.
	if (trackedKey !== filterKey) {
		setTrackedKey(filterKey);
		setIsLoadingMore(false);
		if (filterKey === seedKey) {
			setListing(listingFromPage(seedKey, initial));
		}
	}

	const needsRefresh = listing.key !== filterKey && filterKey !== seedKey;
	const pageSizeHint = initial.pageSize;

	// Static seed, filtered URL → resolve page 1 client-side.
	useEffect(() => {
		if (!needsRefresh) {
			return;
		}
		// No global navigation ping here: `NavigationPendingFallback` would
		// unmount this feed mid-fetch. `ShopProductFeed` shows its own skeleton.
		const controller = new AbortController();
		const url = buildProductsUrl(urlQuery, apiQuery, 1, pageSizeHint);

		void (async () => {
			try {
				const response = await fetch(url, { signal: controller.signal });
				if (!response.ok) {
					throw new Error(`products request failed: ${response.status}`);
				}
				const data = (await response.json()) as ProductPage;
				setListing(listingFromPage(filterKey, data));
			} catch (error) {
				if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
					return;
				}
				// Empty listing with a Retry affordance (`loadMore` refetches page 1).
				setListing({ key: filterKey, products: [], page: 0, pageCount: 1, pageSize: pageSizeHint, total: 0, hasError: true });
			}
		})();

		return () => {
			controller.abort();
		};
	}, [needsRefresh, filterKey, urlQuery, apiQuery, pageSizeHint]);

	const loadMore = useCallback(() => {
		if (isLoadingRef.current || needsRefresh || listing.page >= listing.pageCount) {
			return;
		}
		isLoadingRef.current = true;
		setIsLoadingMore(true);
		setListing((previous) => (previous.hasError ? { ...previous, hasError: false } : previous));

		const listingKey = listing.key;
		const nextPage = listing.page + 1;
		const url = buildProductsUrl(urlQuery, apiQuery, nextPage, listing.pageSize || pageSizeHint);

		void (async () => {
			try {
				const response = await fetch(url);
				if (!response.ok) {
					throw new Error(`products request failed: ${response.status}`);
				}
				const data = (await response.json()) as ProductPage;

				setListing((previous) => {
					// The filters moved on while this page was in flight — drop it.
					if (previous.key !== listingKey) {
						return previous;
					}
					const seen = new Set(previous.products.map((product) => product.id));
					const merged = previous.products.slice();
					for (const product of data.products) {
						if (!seen.has(product.id)) {
							seen.add(product.id);
							merged.push(product);
						}
					}
					return {
						...previous,
						products: merged,
						page: data.page,
						pageCount: data.pageCount,
						pageSize: previous.pageSize || data.pageSize,
						total: data.total,
						hasError: false,
					};
				});
				syncFurthestPageParam(data.page);
			} catch {
				setListing((previous) => (previous.key === listingKey ? { ...previous, hasError: true } : previous));
			} finally {
				isLoadingRef.current = false;
				setIsLoadingMore(false);
			}
		})();
	}, [needsRefresh, listing.key, listing.page, listing.pageCount, listing.pageSize, urlQuery, apiQuery, pageSizeHint]);

	return {
		products: listing.products,
		total: listing.total,
		hasMore: !needsRefresh && listing.page < listing.pageCount,
		isLoadingMore,
		hasError: listing.hasError,
		isRefreshing: needsRefresh,
		loadMore,
	};
}

function parseApiQuery(apiQuery: string): Record<string, string> {
	return Object.fromEntries(new URLSearchParams(apiQuery));
}

function buildProductsUrl(searchQuery: string, apiQuery: string, page: number, pageSize: number): string {
	// Filter-only params (drops utm_*/fbclid/etc.) → better CDN hit ratio.
	const params = listingFilterParams(new URLSearchParams(searchQuery), parseApiQuery(apiQuery));
	params.set(FILTER_PARAM_KEYS.page, String(page));
	if (pageSize > 0) {
		params.set("limit", String(pageSize));
	}
	return `/api/products?${params.toString()}`;
}

/**
 * Mirror the furthest loaded page into the URL without a navigation, so the
 * scrolled position is shareable. `page` is excluded from the listing key,
 * so this never resets or refetches the feed.
 */
function syncFurthestPageParam(page: number): void {
	if (typeof window === "undefined") {
		return;
	}
	const url = new URL(window.location.href);
	if (page <= 1) {
		url.searchParams.delete(FILTER_PARAM_KEYS.page);
	} else {
		url.searchParams.set(FILTER_PARAM_KEYS.page, String(page));
	}
	window.history.replaceState(window.history.state, "", url.toString());
}
