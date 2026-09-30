"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import { normalizeWishlist, toggleWishlistEntry, WISHLIST_STORAGE_KEY, type WishlistEntry } from "@store/shared";

import { useIsSignedIn } from "@/lib/auth/useIsSignedIn";

/**
 * Wishlist shared by every heart on the page. Guests keep it in
 * `localStorage`; signed-in customers use `/api/account/wishlist` (one GET
 * per page load, lazily on the first heart), and a guest list is merged
 * into the account — then cleared locally — on sign-in.
 *
 * State lives on `globalThis` (see `useIsSignedIn` for why).
 */

type Mode = "unknown" | "guest" | "account";

interface WishlistStore {
	mode: Mode;
	entries: WishlistEntry[];
	syncedFor: boolean | null;
	inflight: Promise<void> | null;
	listeners: Set<() => void>;
}

const STORE_KEY = Symbol.for("storefront.wishlistStore.v1");
const EMPTY: WishlistEntry[] = [];

function getStore(): WishlistStore {
	const holder = globalThis as typeof globalThis & { [STORE_KEY]?: WishlistStore };
	holder[STORE_KEY] ??= { mode: "unknown", entries: EMPTY, syncedFor: null, inflight: null, listeners: new Set() };
	return holder[STORE_KEY];
}

function emit(entries: WishlistEntry[], mode?: Mode) {
	const store = getStore();
	store.entries = entries;
	if (mode) store.mode = mode;
	for (const listener of store.listeners) listener();
}

function readGuest(): WishlistEntry[] {
	try {
		const raw = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
		return raw ? normalizeWishlist(JSON.parse(raw) as WishlistEntry[]) : [];
	} catch {
		return [];
	}
}

function writeGuest(entries: WishlistEntry[] | null) {
	try {
		if (entries && entries.length > 0) window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(entries));
		else window.localStorage.removeItem(WISHLIST_STORAGE_KEY);
	} catch {
		// Storage blocked — the list just won't survive a reload.
	}
}

async function syncFor(signedIn: boolean): Promise<void> {
	const store = getStore();
	if (store.syncedFor === signedIn) return store.inflight ?? undefined;
	store.syncedFor = signedIn;
	if (!signedIn) {
		emit(readGuest(), "guest");
		return;
	}
	store.inflight = (async () => {
		const guest = readGuest();
		try {
			const response = await fetch("/api/account/wishlist", {
				method: guest.length > 0 ? "POST" : "GET",
				headers: guest.length > 0 ? { "Content-Type": "application/json" } : undefined,
				body: guest.length > 0 ? JSON.stringify({ entries: guest }) : undefined,
				cache: "no-store",
			});
			if (!response.ok) throw new Error(String(response.status));
			const data = (await response.json()) as { entries?: WishlistEntry[] };
			if (guest.length > 0) writeGuest(null);
			emit(normalizeWishlist(data.entries ?? []), "account");
		} catch {
			// Session gone / network error: keep working locally.
			store.syncedFor = null;
			emit(guest, "guest");
		} finally {
			store.inflight = null;
		}
	})();
	return store.inflight;
}

function subscribe(listener: () => void) {
	const store = getStore();
	store.listeners.add(listener);
	return () => store.listeners.delete(listener);
}

const getSnapshot = () => getStore().entries;
const getServerSnapshot = () => EMPTY;

export interface WishlistApi {
	entries: WishlistEntry[];
	isReady: boolean;
	isSaved: (productId: string) => boolean;
	/** Resolves to the new saved state (unchanged on failure). */
	toggle: (productId: string) => Promise<boolean>;
}

export function useWishlist(): WishlistApi {
	const signedIn = useIsSignedIn();
	const entries = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

	useEffect(() => {
		if (signedIn !== null) void syncFor(signedIn);
	}, [signedIn]);

	const isSaved = useCallback((productId: string) => entries.some((entry) => entry.productId === productId.toLowerCase()), [entries]);

	const toggle = useCallback(async (productId: string) => {
		const store = getStore();
		const previous = store.entries;
		const { entries: next, isSaved: saved } = toggleWishlistEntry(previous, productId);
		emit(next);
		if (store.mode !== "account") {
			writeGuest(next);
			return saved;
		}
		try {
			const response = await fetch("/api/account/wishlist", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ productId, saved }),
			});
			if (!response.ok) throw new Error(String(response.status));
			const data = (await response.json()) as { entries?: WishlistEntry[] };
			emit(normalizeWishlist(data.entries ?? next));
			return saved;
		} catch {
			emit(previous);
			return !saved;
		}
	}, []);

	return { entries, isReady: signedIn !== null, isSaved, toggle };
}

/** Forget the in-memory account list (call on sign-out). */
export function resetWishlist(): void {
	const store = getStore();
	store.syncedFor = null;
	emit(EMPTY, "unknown");
}
