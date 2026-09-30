"use client";

import { useEffect } from "react";

import { currentConsent, useStoredConsent } from "@/lib/consent/consentStore";

declare global {
	interface Window {
		fbq?: ((...args: unknown[]) => void) & { loaded?: boolean };
		ttq?: { page?: () => void; track?: (...args: unknown[]) => void; load?: (id: string) => void; grantConsent?: () => void };
	}
}

function injectInlineScript(id: string, code: string) {
	if (document.getElementById(id)) return;
	const script = document.createElement("script");
	script.id = id;
	script.text = code;
	document.head.appendChild(script);
}

function loadMetaPixel(pixelId: string) {
	injectInlineScript(
		"meta-pixel",
		`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('consent','grant');fbq('init','${pixelId}');fbq('track','PageView');`,
	);
}

function loadTikTokPixel(pixelId: string) {
	injectInlineScript(
		"tiktok-pixel",
		`!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var o=document.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;var a=document.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};ttq.load('${pixelId}');ttq.page();}(window,document,'ttq');`,
	);
}

interface MarketingTagLoaderProps {
	metaPixelId: string;
	tiktokPixelId: string;
}

/**
 * Loads the Meta and TikTok pixels only once marketing consent is in force
 * (immediately when the store's banner is off). Ids are pre-validated on the
 * server (`resolveMarketingTagIds`), so they are safe to interpolate.
 */
export function MarketingTagLoader({ metaPixelId, tiktokPixelId }: MarketingTagLoaderProps) {
	const stored = useStoredConsent();

	useEffect(() => {
		if (stored === undefined || !currentConsent().marketing) return;
		const load = () => {
			if (metaPixelId) loadMetaPixel(metaPixelId);
			if (tiktokPixelId) loadTikTokPixel(tiktokPixelId);
		};
		// Same budget as `lazyOnload`: keep pixel JS off the critical path.
		if (document.readyState === "complete") {
			const handle = window.setTimeout(load, 0);
			return () => window.clearTimeout(handle);
		}
		window.addEventListener("load", load, { once: true });
		return () => window.removeEventListener("load", load);
	}, [stored, metaPixelId, tiktokPixelId]);

	return null;
}
