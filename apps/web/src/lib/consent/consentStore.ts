/**
 * Browser-side consent store over the first-party `consent` cookie (v1).
 *
 * `window.__storeConsentRequired` / `__storeTags` are published by the
 * inline bootstrap in `<head>` (`consentBootstrapScript`) before any tag
 * loads, so every reader agrees with what Google Consent Mode was told.
 */

import { useSyncExternalStore } from "react";

import {
	ACCEPT_ALL_CONSENT,
	CONSENT_COOKIE_NAME,
	CONSENT_MAX_AGE_SECONDS,
	googleConsentSignals,
	readConsentFromCookieHeader,
	REJECT_ALL_CONSENT,
	serializeConsent,
	type ConsentChoice,
	type ConsentState,
} from "@store/shared";

interface StoreTagFlags {
	ga4: boolean;
	gtm: boolean;
	meta: boolean;
	tiktok: boolean;
	/** GA4 is a tag inside the GTM container — conversions go to the dataLayer only. */
	ga4ViaGtm?: boolean;
}

declare global {
	interface Window {
		__storeTags?: StoreTagFlags;
		__storeConsentRequired?: boolean;
		dataLayer?: unknown[];
		gtag?: (...args: unknown[]) => void;
	}
}

/** Fired on `window` to reopen the preferences panel (footer "Cookie settings"). */
export const CONSENT_OPEN_EVENT = "store:consent-open";

const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cachedState: ConsentState | null = null;

function readRaw(): string {
	try {
		return document.cookie ?? "";
	} catch {
		return "";
	}
}

export function readStoredConsent(): ConsentState | null {
	if (typeof document === "undefined") return null;
	const raw = readRaw();
	if (raw !== cachedRaw) {
		cachedRaw = raw;
		cachedState = readConsentFromCookieHeader(raw);
	}
	return cachedState;
}

export function isConsentRequiredOnPage(): boolean {
	return typeof window !== "undefined" && window.__storeConsentRequired === true;
}

export function storeTagFlags(): StoreTagFlags {
	return (typeof window !== "undefined" && window.__storeTags) || { ga4: false, gtm: false, meta: false, tiktok: false, ga4ViaGtm: false };
}

/** Choice in force right now (granted when the banner is off, denied until decided). */
export function currentConsent(): ConsentChoice {
	if (!isConsentRequiredOnPage()) return ACCEPT_ALL_CONSENT;
	const stored = readStoredConsent();
	return stored ? { analytics: stored.analytics, marketing: stored.marketing } : REJECT_ALL_CONSENT;
}

export function saveConsent(choice: ConsentChoice): void {
	const secure = window.location.protocol === "https:" ? "; Secure" : "";
	document.cookie = `${CONSENT_COOKIE_NAME}=${serializeConsent(choice)}; Path=/; Max-Age=${CONSENT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
	window.gtag?.("consent", "update", googleConsentSignals(choice));
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** `undefined` during SSR / before hydration, `null` = no decision yet. */
export function useStoredConsent(): ConsentState | null | undefined {
	return useSyncExternalStore(subscribe, readStoredConsent, () => undefined);
}

export function openConsentPreferences(): void {
	window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
}
