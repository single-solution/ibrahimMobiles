/**
 * Cookie consent — the first-party `consent` cookie (v1) and the Google
 * Consent Mode v2 signals derived from it. Pure and client-safe.
 *
 * Categories:
 *   - essential   always on (session, cart, wishlist, the consent cookie
 *                 itself, first-party aggregate telemetry — legitimate
 *                 interest, disclosed in the privacy policy)
 *   - analytics   Google Analytics 4 / Tag Manager measurement storage
 *   - marketing   Meta + TikTok pixels, Google advertising storage
 *
 * Cookie value: `v1.a{0|1}.m{0|1}.{unixSeconds}` — URL-safe, no encoding.
 */

export const CONSENT_COOKIE_NAME = "consent";
export const CONSENT_COOKIE_VERSION = 1;
/** Re-ask after ~6 months (and whenever the version changes). */
export const CONSENT_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;

export interface ConsentChoice {
	analytics: boolean;
	marketing: boolean;
}

export interface ConsentState extends ConsentChoice {
	version: number;
	/** Unix seconds when the choice was made. */
	decidedAt: number;
}

/** Regex source shared with the inline bootstrap script so both parse identically. */
export const CONSENT_COOKIE_VALUE_PATTERN = "^v1\\.a([01])\\.m([01])\\.(\\d{1,12})$";

const CONSENT_VALUE_REGEX = new RegExp(CONSENT_COOKIE_VALUE_PATTERN);

export function serializeConsent(choice: ConsentChoice, decidedAt: number = Math.floor(Date.now() / 1000)): string {
	return `v${CONSENT_COOKIE_VERSION}.a${choice.analytics ? 1 : 0}.m${choice.marketing ? 1 : 0}.${Math.max(0, Math.floor(decidedAt))}`;
}

/** Parse a cookie value; `null` when absent, malformed or from another version. */
export function parseConsent(raw: string | null | undefined): ConsentState | null {
	if (!raw) return null;
	let value = raw.trim();
	try {
		value = decodeURIComponent(value);
	} catch {
		return null;
	}
	const match = CONSENT_VALUE_REGEX.exec(value);
	if (!match) return null;
	return { version: CONSENT_COOKIE_VERSION, analytics: match[1] === "1", marketing: match[2] === "1", decidedAt: Number(match[3]) };
}

/** Read the consent cookie out of a `document.cookie` / `Cookie` header string. */
export function readConsentFromCookieHeader(cookieHeader: string | null | undefined): ConsentState | null {
	if (!cookieHeader) return null;
	for (const part of cookieHeader.split(";")) {
		const [name, ...rest] = part.trim().split("=");
		if (name === CONSENT_COOKIE_NAME) {
			return parseConsent(rest.join("="));
		}
	}
	return null;
}

export const ACCEPT_ALL_CONSENT: ConsentChoice = Object.freeze({ analytics: true, marketing: true });
export const REJECT_ALL_CONSENT: ConsentChoice = Object.freeze({ analytics: false, marketing: false });

export type GoogleConsentValue = "granted" | "denied";

export interface GoogleConsentSignals {
	ad_storage: GoogleConsentValue;
	ad_user_data: GoogleConsentValue;
	ad_personalization: GoogleConsentValue;
	analytics_storage: GoogleConsentValue;
}

/** Consent Mode v2 `update` payload for a choice. */
export function googleConsentSignals(choice: ConsentChoice): GoogleConsentSignals {
	const ads: GoogleConsentValue = choice.marketing ? "granted" : "denied";
	return {
		ad_storage: ads,
		ad_user_data: ads,
		ad_personalization: ads,
		analytics_storage: choice.analytics ? "granted" : "denied",
	};
}

export interface ConsentConfig {
	/** Admin toggle (`consentBannerEnabled`). */
	bannerEnabled: boolean;
	/** Any GA4 / GTM / Meta / TikTok id configured. */
	hasTags: boolean;
}

/** The banner is shown (and consent enforced) only when enabled AND a tag exists to gate. */
export function isConsentRequired(config: ConsentConfig): boolean {
	return config.bannerEnabled && config.hasTags;
}

/**
 * Effective choice: with consent not required, everything is granted (the
 * admin turned the banner off); otherwise the stored choice, or denied
 * until the visitor decides.
 */
export function effectiveConsent(config: ConsentConfig, stored: ConsentState | null): ConsentChoice {
	if (!isConsentRequired(config)) return ACCEPT_ALL_CONSENT;
	return stored ? { analytics: stored.analytics, marketing: stored.marketing } : REJECT_ALL_CONSENT;
}

export interface ConsentBootstrapOptions {
	/** Enforce consent (banner active). When false every signal defaults to granted. */
	consentRequired: boolean;
	/**
	 * Flags the conversion dispatcher reads (`window.__storeTags`).
	 * `ga4ViaGtm`: GA4 lives inside the GTM container — dataLayer only, no direct gtag events.
	 */
	tags: { ga4: boolean; gtm: boolean; meta: boolean; tiktok: boolean; ga4ViaGtm?: boolean };
}

/**
 * Inline `<head>` script that must run BEFORE GTM / GA load: defines
 * `dataLayer` + `gtag`, publishes `window.__storeTags` / `__storeConsentRequired`
 * for the client dispatcher, sets Consent Mode v2 defaults (denied until granted
 * when consent is required) and immediately applies a stored choice so a
 * returning visitor's tags start in the right state.
 */
export function consentBootstrapScript(options: ConsentBootstrapOptions): string {
	const required = options.consentRequired ? "true" : "false";
	const tags = JSON.stringify({
		ga4: options.tags.ga4,
		gtm: options.tags.gtm,
		meta: options.tags.meta,
		tiktok: options.tags.tiktok,
		ga4ViaGtm: options.tags.ga4ViaGtm === true,
	});
	return [
		"(function(w,d){",
		"w.dataLayer=w.dataLayer||[];",
		"w.gtag=w.gtag||function(){w.dataLayer.push(arguments);};",
		`w.__storeTags=${tags};`,
		`var req=${required};`,
		"w.__storeConsentRequired=req;",
		"var g='granted',n='denied',dv=req?n:g;",
		"w.gtag('consent','default',{ad_storage:dv,ad_user_data:dv,ad_personalization:dv,analytics_storage:dv,functionality_storage:g,security_storage:g,wait_for_update:500});",
		"if(!req)return;",
		`var m=/(?:^|;\\s*)${CONSENT_COOKIE_NAME}=([^;]*)/.exec(d.cookie||'');`,
		`var v=m?new RegExp(${JSON.stringify(CONSENT_COOKIE_VALUE_PATTERN)}).exec(decodeURIComponent(m[1])):null;`,
		"if(v){var a=v[1]==='1'?g:n,k=v[2]==='1'?g:n;w.gtag('consent','update',{ad_storage:k,ad_user_data:k,ad_personalization:k,analytics_storage:a});}",
		"})(window,document);",
	].join("");
}
