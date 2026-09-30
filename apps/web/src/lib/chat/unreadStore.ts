"use client";

/**
 * Shared chat-unread badge store (mobile tab bar + desktop chat FAB).
 *
 * Cost rules (audit #22):
 *   - Only polls for visitors who can actually have unread messages: a
 *     signed-in customer, or a browser that has created / opened a chat
 *     thread (`CHAT_THREAD_MARKER_KEY` in localStorage, set by `transport.ts`).
 *     A browser with no marker at all (e.g. a guest thread created before
 *     this marker existed) is probed exactly once, then remembered.
 *   - One poller for the whole page, however many badges are mounted.
 *   - Every 5 minutes while the tab is visible; paused when hidden; refreshed
 *     (throttled) when the tab becomes visible / focused again.
 */

import { useEffect, useSyncExternalStore } from "react";

import { useIsSignedIn } from "@/lib/auth/useIsSignedIn";
import { fetchChatUnreadSummary } from "@/lib/chat/transport";

const CHAT_THREAD_MARKER_KEY = "chat.thread.v1";
const MARKER_CHANGE_EVENT = "storefront:chat-thread-marker";

const POLL_INTERVAL_MS = 5 * 60_000;
/** Visibility/focus refreshes are skipped if the last fetch is this fresh. */
const FOCUS_REFRESH_MIN_INTERVAL_MS = 60_000;
/** First fetch waits for an idle frame so it never competes with hydration. */
const INITIAL_IDLE_TIMEOUT_MS = 4000;

/* ───────────────────────── thread marker ───────────────────────── */

type MarkerState = "thread" | "none" | "unknown";

function readMarker(): MarkerState {
	try {
		const value = window.localStorage.getItem(CHAT_THREAD_MARKER_KEY);
		return value === "1" ? "thread" : value === "0" ? "none" : "unknown";
	} catch {
		// Storage blocked → can't remember anything; don't poll.
		return "none";
	}
}

function writeMarker(hasThread: boolean): void {
	try {
		const next = hasThread ? "1" : "0";
		if (window.localStorage.getItem(CHAT_THREAD_MARKER_KEY) === next) return;
		window.localStorage.setItem(CHAT_THREAD_MARKER_KEY, next);
	} catch {
		return;
	}
	window.dispatchEvent(new Event(MARKER_CHANGE_EVENT));
}

function subscribeMarker(listener: () => void): () => void {
	const onStorage = (event: StorageEvent) => {
		if (event.key === CHAT_THREAD_MARKER_KEY) listener();
	};
	window.addEventListener("storage", onStorage);
	window.addEventListener(MARKER_CHANGE_EVENT, listener);
	return () => {
		window.removeEventListener("storage", onStorage);
		window.removeEventListener(MARKER_CHANGE_EVENT, listener);
	};
}

/** Remember whether this browser has a chat thread (gates the unread badge poll). */
export function setChatThreadMarker(hasThread: boolean): void {
	if (typeof window === "undefined") return;
	writeMarker(hasThread);
}

/* ───────────────────────── unread count ───────────────────────── */

interface UnreadStore {
	count: number;
	lastFetchedAt: number;
	inflight: Promise<void> | null;
	listeners: Set<() => void>;
	pollerRefs: number;
	pollTimer: number | null;
	idleHandle: number | null;
	/** Attached visibility/focus handler (kept so any chunk copy can detach it). */
	activityHandler: (() => void) | null;
}

/**
 * Lives on `globalThis` (registered symbol): Turbopack may inline this module
 * into several chunks, and per-chunk module state would mean one poller per
 * copy (the tab bar and the FAB each polling).
 */
const STORE_KEY = Symbol.for("storefront.chatUnreadStore.v1");

function getStore(): UnreadStore {
	const holder = globalThis as typeof globalThis & { [STORE_KEY]?: UnreadStore };
	holder[STORE_KEY] ??= { count: 0, lastFetchedAt: 0, inflight: null, listeners: new Set(), pollerRefs: 0, pollTimer: null, idleHandle: null, activityHandler: null };
	return holder[STORE_KEY];
}

function publish(count: number): void {
	const store = getStore();
	if (count === store.count) return;
	store.count = count;
	for (const listener of store.listeners) listener();
}

async function fetchUnread(): Promise<void> {
	const store = getStore();
	if (store.inflight) return store.inflight;
	store.inflight = (async () => {
		try {
			const count = await fetchChatUnreadSummary();
			publish(count);
			// One-time probe for marker-less browsers: remember the outcome so
			// visitors without a thread never poll again.
			if (readMarker() === "unknown") {
				writeMarker(count > 0);
			}
		} catch {
			// badge is best-effort
		} finally {
			store.lastFetchedAt = Date.now();
			store.inflight = null;
		}
	})();
	return store.inflight;
}

function isVisible(): boolean {
	return document.visibilityState === "visible";
}

function schedulePoll(): void {
	const store = getStore();
	if (store.pollTimer !== null) return;
	store.pollTimer = window.setInterval(() => {
		if (isVisible()) void fetchUnread();
	}, POLL_INTERVAL_MS);
}

function clearPoll(): void {
	const store = getStore();
	if (store.pollTimer !== null) {
		window.clearInterval(store.pollTimer);
		store.pollTimer = null;
	}
}

function onVisibilityOrFocus(): void {
	if (!isVisible()) {
		clearPoll();
		return;
	}
	schedulePoll();
	if (Date.now() - getStore().lastFetchedAt >= FOCUS_REFRESH_MIN_INTERVAL_MS) {
		void fetchUnread();
	}
}

function startPoller(): void {
	const store = getStore();
	const kickoff = () => {
		store.idleHandle = null;
		if (isVisible()) void fetchUnread();
	};
	store.idleHandle =
		typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(kickoff, { timeout: INITIAL_IDLE_TIMEOUT_MS }) : window.setTimeout(kickoff, 2500);
	if (isVisible()) schedulePoll();
	store.activityHandler = onVisibilityOrFocus;
	document.addEventListener("visibilitychange", store.activityHandler);
	window.addEventListener("focus", store.activityHandler);
}

function stopPoller(): void {
	const store = getStore();
	if (store.idleHandle !== null) {
		if (typeof window.cancelIdleCallback === "function") {
			window.cancelIdleCallback(store.idleHandle);
		} else {
			window.clearTimeout(store.idleHandle);
		}
		store.idleHandle = null;
	}
	clearPoll();
	if (store.activityHandler) {
		document.removeEventListener("visibilitychange", store.activityHandler);
		window.removeEventListener("focus", store.activityHandler);
		store.activityHandler = null;
	}
}

function acquirePoller(): () => void {
	const store = getStore();
	store.pollerRefs += 1;
	if (store.pollerRefs === 1) startPoller();
	return () => {
		store.pollerRefs -= 1;
		if (store.pollerRefs === 0) stopPoller();
	};
}

function subscribeUnread(listener: () => void): () => void {
	const store = getStore();
	store.listeners.add(listener);
	return () => {
		store.listeners.delete(listener);
	};
}

/** Force a refresh now (e.g. after the chat panel closes). No-op when nobody is eligible. */
export function refreshChatUnread(): void {
	if (getStore().pollerRefs > 0) void fetchUnread();
}

/**
 * Unread badge count. `enabled` = chat feature on. Returns 0 (and never hits
 * the network) for visitors with no session and no chat thread.
 */
export function useChatUnread(enabled: boolean): number {
	const signedIn = useIsSignedIn();
	const marker = useSyncExternalStore(subscribeMarker, readMarker, () => "none" as MarkerState);
	const isEligible = enabled && (signedIn === true || marker !== "none");

	useEffect(() => {
		if (!isEligible) return;
		return acquirePoller();
	}, [isEligible]);

	const count = useSyncExternalStore(
		subscribeUnread,
		() => getStore().count,
		() => 0,
	);
	return isEligible ? count : 0;
}
