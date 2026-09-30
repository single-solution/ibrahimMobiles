"use client";

import { useSyncExternalStore } from "react";
import type { ActiveOffer } from "@store/shared";

/**
 * Offers power every price line (cart, drawer, PDP). One module-level store
 * serves every `useActiveOffers()` subscriber: a single in-flight request is
 * shared across all hook instances (product cards must never fetch on their
 * own), and there is **no polling**.
 *
 * Freshness: loaded once per page session, then re-checked when the tab
 * becomes visible again — at most once every 5 minutes. `/api/offers` is
 * CDN-cached (`s-maxage=60`), so a re-check rarely reaches a function.
 * Checkout re-prices server-side, so a briefly stale badge is harmless.
 */
const RECHECK_MIN_INTERVAL_MS = 5 * 60_000;

type OffersSnapshot = { offers: ActiveOffer[]; isLoading: boolean };

interface OffersStore {
	cachedOffers: ActiveOffer[] | null;
	cachedAt: number;
	inflight: Promise<ActiveOffer[]> | null;
	snapshot: OffersSnapshot;
	listeners: Set<() => void>;
	/** The attached handler (kept so any chunk copy can detach it). */
	visibilityHandler: (() => void) | null;
}

/**
 * Turbopack can inline this module into several chunks (each with its own
 * module scope), so the store lives on `globalThis` under a registered
 * symbol — one store per page, however many chunk copies exist.
 */
const STORE_KEY = Symbol.for("storefront.activeOffersStore.v1");

function getStore(): OffersStore {
	const holder = globalThis as typeof globalThis & { [STORE_KEY]?: OffersStore };
	holder[STORE_KEY] ??= {
		cachedOffers: null,
		cachedAt: 0,
		inflight: null,
		snapshot: { offers: [], isLoading: true },
		listeners: new Set(),
		visibilityHandler: null,
	};
	return holder[STORE_KEY];
}

const serverSnapshot: OffersSnapshot = { offers: [], isLoading: true };

function publishSnapshot(next: OffersSnapshot): void {
	const store = getStore();
	if (next.isLoading === store.snapshot.isLoading && next.offers === store.snapshot.offers) {
		return;
	}
	store.snapshot = next;
	for (const listener of store.listeners) {
		listener();
	}
}

function getSnapshot(): OffersSnapshot {
	return getStore().snapshot;
}

function getServerSnapshot(): OffersSnapshot {
	return serverSnapshot;
}

function subscribe(listener: () => void): () => void {
	const store = getStore();
	store.listeners.add(listener);
	if (store.listeners.size === 1) {
		startGlobalSync();
	}
	return () => {
		store.listeners.delete(listener);
		if (store.listeners.size === 0) {
			stopGlobalSync();
		}
	};
}

/** Fetch `/api/offers`, sharing one in-flight request across all callers. */
function loadOffers(): Promise<ActiveOffer[]> {
	const store = getStore();
	if (store.inflight) {
		return store.inflight;
	}
	// Intentionally best-effort: offers only decorate displayed prices (the
	// server re-prices every order), so failures fall back to the last good list.
	store.inflight = (async () => {
		try {
			const response = await fetch("/api/offers");
			if (!response.ok) {
				return store.cachedOffers ?? [];
			}
			const data = (await response.json()) as ActiveOffer[];
			store.cachedOffers = data;
			store.cachedAt = Date.now();
			return data;
		} catch {
			return store.cachedOffers ?? [];
		} finally {
			store.inflight = null;
		}
	})();
	return store.inflight;
}

async function refreshOffers(): Promise<void> {
	const store = getStore();
	publishSnapshot({ offers: store.cachedOffers ?? [], isLoading: store.cachedOffers === null });
	const next = await loadOffers();
	publishSnapshot({ offers: next, isLoading: false });
}

function isStale(): boolean {
	const store = getStore();
	return store.cachedOffers === null || Date.now() - store.cachedAt >= RECHECK_MIN_INTERVAL_MS;
}

function onVisibilityChange(): void {
	if (document.visibilityState === "visible" && isStale()) {
		void refreshOffers();
	}
}

function startGlobalSync(): void {
	const store = getStore();
	if (isStale()) {
		void refreshOffers();
	} else {
		publishSnapshot({ offers: store.cachedOffers ?? [], isLoading: false });
	}
	if (!store.visibilityHandler) {
		store.visibilityHandler = onVisibilityChange;
		document.addEventListener("visibilitychange", store.visibilityHandler);
	}
}

function stopGlobalSync(): void {
	const store = getStore();
	if (store.visibilityHandler) {
		document.removeEventListener("visibilitychange", store.visibilityHandler);
		store.visibilityHandler = null;
	}
}

export function useActiveOffers(): OffersSnapshot {
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
