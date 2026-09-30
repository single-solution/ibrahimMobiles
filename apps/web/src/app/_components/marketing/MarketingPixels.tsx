import Script from "next/script";

import { consentBootstrapScript, type MarketingTagIds } from "@store/shared";

/**
 * Analytics + ad-network tags configured in admin → Marketing. Each block is
 * a no-op when its id is empty, so a fresh install ships zero third-party
 * scripts.
 *
 * Consent (A5):
 * - `consentBootstrapScript` runs inline in `<head>` BEFORE any Google tag:
 *   Consent Mode v2 defaults are `denied` until the visitor accepts (when
 *   the banner is active) and a stored `consent` cookie is applied at once.
 * - GTM / GA4 load here (`lazyOnload`) and honour those signals.
 * - Meta / TikTok are NOT loaded here — `MarketingTagLoader` (client) injects
 *   them only after marketing consent.
 *
 * GA4 inside GTM (`ga4ViaGtm`, admin toggle): gtag.js is not loaded for
 * the GA4 ID — the container's GA4 tag handles page views and conversions,
 * so nothing is counted twice.
 *
 * `lazyOnload` keeps tag JS off the main thread between FCP and TTI; the
 * `dataLayer` queue holds any event fired before the loader arrives.
 */
export interface MarketingPixelsProps {
	ids: MarketingTagIds;
	/** Banner active → Consent Mode defaults denied. */
	consentRequired: boolean;
	/** GA4 is managed inside the GTM container (see `isGa4ManagedByGtm`). */
	ga4ViaGtm: boolean;
}

export function MarketingPixels({ ids, consentRequired, ga4ViaGtm }: MarketingPixelsProps) {
	const hasGoogle = Boolean(ids.ga4 || ids.gtm);
	const hasAny = hasGoogle || Boolean(ids.meta || ids.tiktok);
	if (!hasAny) {
		return null;
	}
	return (
		<>
			<script
				id="consent-bootstrap"
				dangerouslySetInnerHTML={{
					__html: consentBootstrapScript({
						consentRequired,
						tags: { ga4: Boolean(ids.ga4), gtm: Boolean(ids.gtm), meta: Boolean(ids.meta), tiktok: Boolean(ids.tiktok), ga4ViaGtm },
					}),
				}}
			/>

			{ids.gtm ? (
				<Script id="gtm-loader" strategy="lazyOnload">
					{`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${ids.gtm}');`}
				</Script>
			) : null}

			{ids.ga4 && !ga4ViaGtm ? (
				<>
					<Script id="ga4-loader" src={`https://www.googletagmanager.com/gtag/js?id=${ids.ga4}`} strategy="lazyOnload" />
					<Script id="ga4-init" strategy="lazyOnload">
						{`window.gtag('js', new Date());
window.gtag('config', '${ids.ga4}');`}
					</Script>
				</>
			) : null}
		</>
	);
}

/**
 * `<noscript>` GTM iframe fallback — must sit at the top of `<body>`.
 * Omitted while consent is required: without JavaScript the visitor can't
 * give consent and Consent Mode defaults can't apply.
 */
export function MarketingPixelsNoScript({ googleTagManagerId, consentRequired }: { googleTagManagerId: string; consentRequired: boolean }) {
	if (!googleTagManagerId || consentRequired) return null;
	return (
		<noscript>
			<iframe src={`https://www.googletagmanager.com/ns.html?id=${googleTagManagerId}`} height="0" width="0" style={{ display: "none", visibility: "hidden" }} />
		</noscript>
	);
}
