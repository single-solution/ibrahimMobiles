/**
 * Server-paged "scroll to load more" state for the admin list workspaces.
 *
 * Mirrors the storefront `useInfiniteProducts` pattern (one shape across the
 * codebase): seeded with the SSR first page so navigation is flash-free, then
 * appends subsequent pages from the surface's list endpoint over the shared
 * `{ items, total, page, limit }` envelope. The accumulated list is de-duped
 * by id. A change to the listing identity (`paramsKey` — search + filters,
 * synced to the URL by the caller) resets back to the fresh SSR seed.
 *
 * When a fresh `initial` arrives for the *same* listing (e.g. a `router.refresh()`
 * after a mutation), the new server page is reconciled as the authoritative head
 * — adopting edits, new top rows, and an updated total — while any deeper pages
 * already loaded via `loadMore` are preserved as the tail. That lets the existing
 * `router.refresh()` calls reflect changes without dropping the loaded list or the
 * scroll position.
 */
"use client";

import { useCallback, useMemo, useRef, useState } from "react";

import { apiFetch } from "@/lib/api";
import type { ListResponse } from "@/lib/api/listOptions";

interface UseInfiniteListArgs<TItem> {
	/** List endpoint base, e.g. `/api/orders`. */
	endpoint: string;
	/** SSR first page for the current params — the seed and reset target. */
	initial: ListResponse<TItem>;
	/**
	 * Query params (search + surface filters) that define the listing. Must be
	 * memoised by the caller so the loadMore callback and reset key stay stable
	 * across re-renders.
	 */
	params: Record<string, string>;
}

interface UseInfiniteListResult<TItem> {
	items: TItem[];
	total: number;
	hasMore: boolean;
	isLoadingMore: boolean;
	hasError: boolean;
	loadMore: () => void;
	/** Replace one item in place (optimistic updates) without a refetch. */
	patchItem: (id: string, patch: Partial<TItem>) => void;
	/** Drop one item from the loaded list (optimistic delete). */
	removeItem: (id: string) => void;
}

interface ListState<TItem> {
	/** Listing identity (`stableKey(params)`) these items belong to. */
	key: string;
	/** The SSR page this state was last reconciled with. */
	seed: ListResponse<TItem>;
	items: TItem[];
	total: number;
	page: number;
	limit: number;
}

function seedState<TItem>(key: string, initial: ListResponse<TItem>): ListState<TItem> {
	return { key, seed: initial, items: initial.items, total: initial.total, page: initial.page, limit: initial.limit };
}

function appendUnique<TItem extends { id: string }>(previous: TItem[], next: TItem[]): TItem[] {
	const seen = new Set(previous.map((item) => item.id));
	const merged = previous.slice();
	for (const item of next) {
		if (!seen.has(item.id)) {
			seen.add(item.id);
			merged.push(item);
		}
	}
	return merged;
}

export function useInfiniteList<TItem extends { id: string }>({ endpoint, initial, params }: UseInfiniteListArgs<TItem>): UseInfiniteListResult<TItem> {
	const listKey = useMemo(() => stableKey(params), [params]);

	const [state, setState] = useState<ListState<TItem>>(() => seedState(listKey, initial));
	const [isLoadingMore, setIsLoadingMore] = useState(false);
	const [hasError, setHasError] = useState(false);
	// Only touched from event handlers / async callbacks (never during render):
	// de-dupes concurrent `loadMore` calls fired before the next render.
	const loadingRef = useRef(false);

	// "Adjust state when props change" during render (no effect, no refs):
	let current = state;
	if (state.key !== listKey) {
		// Listing identity changed (filter/search) — reset to the fresh SSR seed.
		current = seedState(listKey, initial);
		setState(current);
		setIsLoadingMore(false);
		setHasError(false);
	} else if (state.seed !== initial) {
		// Same listing, fresh server data (router.refresh after a mutation). Adopt
		// the new page as the head; keep already-loaded deeper pages as the tail.
		const headIds = new Set(initial.items.map((item) => item.id));
		current = { ...state, seed: initial, items: [...initial.items, ...state.items.filter((item) => !headIds.has(item.id))], total: initial.total };
		setState(current);
	}

	const { key: currentKey, page: currentPage, limit: currentLimit, total: currentTotal } = current;
	const loadedCount = current.items.length;

	const loadMore = useCallback(() => {
		if (loadingRef.current || loadedCount >= currentTotal) {
			return;
		}
		loadingRef.current = true;
		setIsLoadingMore(true);
		setHasError(false);

		const query = new URLSearchParams();
		for (const [key, value] of Object.entries(params)) {
			if (value) {
				query.set(key, value);
			}
		}
		query.set("page", String(currentPage + 1));
		query.set("limit", String(currentLimit));

		void (async () => {
			try {
				const data = await apiFetch<ListResponse<TItem>>(`${endpoint}?${query.toString()}`);
				// Drop the page if the listing changed while it was in flight.
				setState((previous) => (previous.key !== currentKey ? previous : { ...previous, items: appendUnique(previous.items, data.items), page: data.page, total: data.total }));
			} catch {
				setHasError(true);
			} finally {
				loadingRef.current = false;
				setIsLoadingMore(false);
			}
		})();
	}, [endpoint, params, currentKey, currentPage, currentLimit, currentTotal, loadedCount]);

	const patchItem = useCallback((id: string, patch: Partial<TItem>) => {
		setState((previous) => ({ ...previous, items: previous.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) }));
	}, []);

	const removeItem = useCallback((id: string) => {
		setState((previous) => ({ ...previous, items: previous.items.filter((item) => item.id !== id), total: Math.max(0, previous.total - 1) }));
	}, []);

	return {
		items: current.items,
		total: current.total,
		hasMore: current.items.length < current.total,
		isLoadingMore,
		hasError,
		loadMore,
		patchItem,
		removeItem,
	};
}

function stableKey(params: Record<string, string>): string {
	const sorted = new URLSearchParams();
	for (const key of Object.keys(params).sort()) {
		if (params[key]) {
			sorted.set(key, params[key]);
		}
	}
	return sorted.toString();
}
