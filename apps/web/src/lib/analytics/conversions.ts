/**
 * Client conversion dispatcher — ViewContent, AddToCart, InitiateCheckout,
 * Purchase, Search, Contact → GA4 (gtag / GTM dataLayer), Meta (fbq) and
 * TikTok (ttq), plus a bounded first-party telemetry row.
 *
 * Each network only receives the event when its tag is configured AND the
 * relevant consent is in force: Google tags run in Consent Mode (they get
 * the event and apply the consent signals themselves); Meta / TikTok need
 * marketing consent (they are not even loaded without it).
 *
 * GA4 + GTM: when the admin marks "GA4 is managed inside GTM" (and both IDs
 * are set) the direct gtag event is skipped — the GTM container's GA4 tag
 * picks the event up from the `dataLayer`, so it is counted once.
 */

import { buildConversionPayloads, buildFirstPartyConversion, type ConversionEvent, type ConversionItem } from "@store/shared";

import { currentConsent, storeTagFlags } from "@/lib/consent/consentStore";
import { getSessionId, getVisitorId, sendTelemetry } from "@/lib/telemetry/telemetryQueue";

export function trackConversion(event: ConversionEvent): void {
	if (typeof window === "undefined") return;
	try {
		const payloads = buildConversionPayloads(event);
		const tags = storeTagFlags();
		const consent = currentConsent();

		const ga4ViaGtm = tags.gtm && tags.ga4ViaGtm === true;
		if (tags.ga4 && !ga4ViaGtm && typeof window.gtag === "function") {
			window.gtag("event", payloads.ga4.event, payloads.ga4.params);
		}
		if (tags.gtm && Array.isArray(window.dataLayer)) {
			// GA4 ecommerce convention for GTM: clear the previous ecommerce object first.
			if ("items" in payloads.ga4.params) window.dataLayer.push({ ecommerce: null });
			const { items, ...rest } = payloads.ga4.params as { items?: unknown };
			window.dataLayer.push({ event: payloads.ga4.event, ...(items ? { ecommerce: { ...rest, items } } : rest) });
		}
		if (consent.marketing && tags.meta && typeof window.fbq === "function") {
			window.fbq("track", payloads.meta.event, payloads.meta.params);
		}
		if (consent.marketing && tags.tiktok && window.ttq && typeof window.ttq.track === "function") {
			window.ttq.track(payloads.tiktok.event, payloads.tiktok.params);
		}

		const firstParty = buildFirstPartyConversion(event);
		sendTelemetry({
			eventType: "custom",
			path: window.location.pathname,
			sessionId: getSessionId(),
			visitorId: getVisitorId(),
			eventName: firstParty.eventName,
			eventData: firstParty.eventData,
		});
	} catch {
		// Analytics must never break the storefront.
	}
}

interface CartLineLike {
	productId: string;
	variantId: string;
	productName: string;
	brandName?: string;
	categorySlug?: string;
	gradeSlug?: string;
	unitPriceRupees: number;
	quantity: number;
}

export function cartLinesToConversionItems(lines: ReadonlyArray<CartLineLike>): ConversionItem[] {
	return lines.map((line) => ({
		variantId: line.variantId,
		productId: line.productId,
		name: line.brandName ? `${line.brandName} ${line.productName}` : line.productName,
		brand: line.brandName,
		category: line.categorySlug,
		variant: line.gradeSlug,
		unitPrice: line.unitPriceRupees,
		quantity: line.quantity,
	}));
}
