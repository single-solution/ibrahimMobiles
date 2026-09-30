"use client";

import { useSyncExternalStore } from "react";

/**
 * Signed-in store shared by every mounted hook (header, tab bar, chat
 * widget): one `/api/auth/session` request per page load, one in-flight
 * request at a time, and focus/visibility re-checks throttled to once every
 * 5 minutes. Explicit `refreshSignedIn()` / `setSignedIn()` calls (after
 * sign-in / sign-out) bypass the throttle.
 *
 * State lives on `globalThis` (registered symbol): Turbopack may inline this
 * module into several chunks, and module-level variables would then be
 * per-chunk copies that each fetch the session.
 */
const FOCUS_REFRESH_MIN_INTERVAL_MS = 5 * 60_000;

interface SignedInStore {
	value: boolean | null;
	checkedAt: number;
	inflight: Promise<boolean> | null;
	listeners: Set<() => void>;
	/** Attached focus/visibility handler (kept so any chunk copy can detach it). */
	focusHandler: (() => void) | null;
}

const STORE_KEY = Symbol.for("storefront.signedInStore.v1");

function getStore(): SignedInStore {
	const holder = globalThis as typeof globalThis & { [STORE_KEY]?: SignedInStore };
	holder[STORE_KEY] ??= { value: null, checkedAt: 0, inflight: null, listeners: new Set(), focusHandler: null };
	return holder[STORE_KEY];
}

function emit(value: boolean | null): void {
	const store = getStore();
	store.checkedAt = Date.now();
	if (value === store.value) {
		return;
	}
	store.value = value;
	for (const listener of store.listeners) listener();
}

/** Intentionally best-effort: any failure reads as "signed out" (UI hint only; routes enforce auth). */
async function fetchSignedIn(): Promise<boolean> {
	try {
		const response = await fetch("/api/auth/session", {
			headers: { accept: "application/json" },
			cache: "no-store",
		});
		if (!response.ok) {
			return false;
		}
		const data = (await response.json()) as { user?: unknown } | null;
		return Boolean(data?.user);
	} catch {
		return false;
	}
}

function checkSession(): Promise<boolean> {
	const store = getStore();
	if (!store.inflight) {
		store.inflight = fetchSignedIn()
			.then((value) => {
				emit(value);
				return value;
			})
			.finally(() => {
				store.inflight = null;
			});
	}
	return store.inflight;
}

/** Re-check the session now (deduped) and broadcast the result to every mounted hook. */
export function refreshSignedIn(): void {
	void checkSession();
}

/**
 * Optimistically set the flag without a round-trip — call right after a
 * successful sign-in / sign-out so storefront chrome updates immediately
 * instead of waiting for the next focus event or full reload.
 */
export function setSignedIn(value: boolean): void {
	emit(value);
}

function refreshIfStale(): void {
	if (document.visibilityState === "hidden") {
		return;
	}
	if (Date.now() - getStore().checkedAt >= FOCUS_REFRESH_MIN_INTERVAL_MS) {
		void checkSession();
	}
}

function subscribe(listener: () => void): () => void {
	const store = getStore();
	store.listeners.add(listener);
	if (store.listeners.size === 1) {
		if (store.value === null) {
			void checkSession();
		}
		if (!store.focusHandler) {
			store.focusHandler = refreshIfStale;
			window.addEventListener("focus", store.focusHandler);
			document.addEventListener("visibilitychange", store.focusHandler);
		}
	}
	return () => {
		store.listeners.delete(listener);
		if (store.listeners.size === 0 && store.focusHandler) {
			window.removeEventListener("focus", store.focusHandler);
			document.removeEventListener("visibilitychange", store.focusHandler);
			store.focusHandler = null;
		}
	};
}

function getSnapshot(): boolean | null {
	return getStore().value;
}

function getServerSnapshot(): boolean | null {
	return null;
}

/**
 * Client-only signed-in flag for storefront chrome (header account link).
 * Returns `null` until the first check resolves so the server / initial render
 * stays neutral and there's no hydration mismatch. Re-checks on tab focus
 * (throttled) to pick up sign-in / sign-out that happened elsewhere.
 */
export function useIsSignedIn(): boolean | null {
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
