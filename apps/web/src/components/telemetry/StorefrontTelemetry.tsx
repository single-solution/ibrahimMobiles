"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import type { WebVitalMetric, VitalRating, AnalyticsEventType } from "@store/db";

import { getSessionId, getVisitorId, sendTelemetry } from "@/lib/telemetry/telemetryQueue";

/** Fraction of page loads that report Core Web Vitals. */
const WEB_VITALS_SAMPLE_RATE = 0.1;
let vitalsSampled: boolean | null = null;

function isVitalsSampled(): boolean {
	if (vitalsSampled === null) {
		vitalsSampled = Math.random() < WEB_VITALS_SAMPLE_RATE;
	}
	return vitalsSampled;
}

export function StorefrontTelemetry() {
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const prevPathRef = useRef<string | null>(null);
	/** Start of the not-yet-reported slice of time on the current page (set in effect). */
	const pageEnteredAtRef = useRef<number>(0);

	// 1. Pageview, Search, 404, and Duration Tracking
	useEffect(() => {
		if (!pathname) return;

		const fullPath = searchParams?.toString() ? `${pathname}?${searchParams.toString()}` : pathname;
		const now = Date.now();

		// Record duration on previous page before navigating
		if (prevPathRef.current && prevPathRef.current !== fullPath && pageEnteredAtRef.current > 0) {
			const durationMs = now - pageEnteredAtRef.current;
			sendTelemetry({
				eventType: "page_view",
				path: prevPathRef.current,
				sessionId: getSessionId(),
				visitorId: getVisitorId(),
				durationMs,
			});
		}

		pageEnteredAtRef.current = now;
		prevPathRef.current = fullPath;

		const is404 = document.title.toLowerCase().includes("404") || document.title.toLowerCase().includes("not found");
		const searchQuery = searchParams?.get("q") || searchParams?.get("query") || searchParams?.get("search");

		let eventType: AnalyticsEventType = "page_view";
		if (is404) {
			eventType = "error_404";
		} else if (searchQuery && (pathname.includes("search") || pathname.includes("catalog") || pathname === "/")) {
			eventType = "search";
		}

		sendTelemetry({
			eventType,
			path: fullPath,
			title: document.title,
			referrer: document.referrer || "direct",
			sessionId: getSessionId(),
			visitorId: getVisitorId(),
			eventName: searchQuery ? `search:${searchQuery.slice(0, 50)}` : is404 ? "error_404" : undefined,
			eventData: searchQuery ? { query: searchQuery } : undefined,
		});

		// On hide, report the time slice since the last checkpoint and restart
		// the clock on return — durations sum correctly instead of being
		// re-reported (overlapping) on every hide + the next navigation.
		const handleVisibilityChange = () => {
			if (!prevPathRef.current) return;
			if (document.visibilityState === "hidden") {
				if (pageEnteredAtRef.current > 0) {
					sendTelemetry({
						eventType: "page_view",
						path: prevPathRef.current,
						sessionId: getSessionId(),
						visitorId: getVisitorId(),
						durationMs: Date.now() - pageEnteredAtRef.current,
					});
					pageEnteredAtRef.current = 0;
				}
				// The document-level listener flushes in a microtask, so this
				// duration event rides the same beacon.
			} else {
				pageEnteredAtRef.current = Date.now();
			}
		};

		document.addEventListener("visibilitychange", handleVisibilityChange);
		return () => {
			document.removeEventListener("visibilitychange", handleVisibilityChange);
		};
	}, [pathname, searchParams]);

	// 2. Core Web Vitals Tracking (LCP, CLS, INP, FCP, TTFB) — 10% of page loads.
	useReportWebVitals((metric) => {
		if (typeof window === "undefined" || !isVitalsSampled()) return;

		const name = metric.name.toUpperCase() as WebVitalMetric;
		const rating = (metric.rating as VitalRating) || "good";
		const value = name === "CLS" ? metric.value : Math.round(metric.value);

		sendTelemetry({
			eventType: "web_vital",
			path: pathname || window.location.pathname,
			sessionId: getSessionId(),
			visitorId: getVisitorId(),
			vitalMetric: name,
			vitalValue: value,
			vitalRating: rating,
			eventData: { sampleRate: WEB_VITALS_SAMPLE_RATE },
		});
	});

	return null;
}
