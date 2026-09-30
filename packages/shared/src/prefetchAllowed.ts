/**
 * Bandwidth-aware gates for opportunistic route prefetching, shared by the
 * storefront and admin `usePrefetchOnIntent` hooks.
 *
 * The Network Information API (`navigator.connection`) exists on Chromium
 * only (desktop, Android, Samsung Internet). Safari/Firefox don't implement
 * it — `undefined` is treated as "allow" for intent prefetch.
 */

interface NetworkInformationLike {
	saveData?: boolean;
	effectiveType?: "slow-2g" | "2g" | "3g" | "4g" | string;
}

interface NavigatorWithConnection {
	connection?: NetworkInformationLike;
}

export interface PrefetchAllowedOptions {
	/**
	 * Allow intent prefetch on an effective `3g` connection. Default `false`
	 * (storefront: shoppers on slow mobile data). Admin passes `true` — it
	 * runs on operator Wi-Fi, so only Data Saver and 2g skip.
	 */
	allow3g?: boolean;
}

function getConnection(): NetworkInformationLike | undefined {
	return (navigator as Navigator & NavigatorWithConnection).connection;
}

/**
 * Return `true` when it's safe to fire an intent (pointer-down / focus) prefetch.
 *
 * - Server side → `false` (no network info available).
 * - Data Saver enabled → `false`.
 * - slow-2g / 2g (and 3g unless `allow3g`) → `false`.
 * - Connection API missing (Safari, Firefox, older browsers) → `true`.
 * - 4g or unknown effective type → `true`.
 */
export function prefetchAllowed({ allow3g = false }: PrefetchAllowedOptions = {}): boolean {
	if (typeof navigator === "undefined") {
		return false;
	}
	const connection = getConnection();
	if (!connection) {
		return true;
	}
	if (connection.saveData === true) {
		return false;
	}
	if (connection.effectiveType === "slow-2g" || connection.effectiveType === "2g") {
		return false;
	}
	if (connection.effectiveType === "3g" && !allow3g) {
		return false;
	}
	return true;
}

/**
 * Stricter gate for *speculative* idle prefetch (no user intent): only when
 * the browser positively reports a 4g connection without Data Saver. Browsers
 * without the Network Information API (Safari, Firefox) skip it.
 */
export function idlePrefetchAllowed(): boolean {
	if (typeof navigator === "undefined") {
		return false;
	}
	const connection = getConnection();
	return Boolean(connection && connection.saveData !== true && connection.effectiveType === "4g");
}
