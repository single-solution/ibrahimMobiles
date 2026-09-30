"use client";

import { useSyncExternalStore } from "react";

/** Tailwind `md` in this project is 40rem (`--breakpoint-md` in globals.css). */
export const DESKTOP_MEDIA_QUERY = "(min-width: 40rem)";
export const MOBILE_MEDIA_QUERY = "(max-width: 39.999rem)";

function subscribe(query: string) {
	return (onChange: () => void) => {
		const media = window.matchMedia(query);
		media.addEventListener("change", onChange);
		return () => media.removeEventListener("change", onChange);
	};
}

const subscribers = new Map<string, (onChange: () => void) => () => void>();

/**
 * `true` once hydrated on a viewport where `query` matches. The server (and
 * the hydration pass) always see `false`, so markup rendered from this flag
 * must match the inactive state — it flips on the next client render, with
 * no hydration mismatch.
 *
 * Used by chrome that is CSS-hidden off its breakpoint (desktop `Header` is
 * `hidden md:block`, `MobileHeader` is `md:hidden`) to skip its scroll
 * listener and live hooks on the device that never shows it.
 */
export function useBreakpointActive(query: string): boolean {
	let subscribeToQuery = subscribers.get(query);
	if (!subscribeToQuery) {
		subscribeToQuery = subscribe(query);
		subscribers.set(query, subscribeToQuery);
	}
	return useSyncExternalStore(
		subscribeToQuery,
		() => window.matchMedia(query).matches,
		() => false,
	);
}
