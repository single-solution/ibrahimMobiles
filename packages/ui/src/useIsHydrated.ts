"use client";

import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * `false` during SSR and the hydration render, `true` afterwards. Replaces the
 * `useState(false)` + `useEffect(() => setMounted(true))` pattern without a
 * second render pass (portals that need `document.body`, persisted-store UI).
 */
export function useIsHydrated(): boolean {
	return useSyncExternalStore(noopSubscribe, getClientSnapshot, getServerSnapshot);
}
