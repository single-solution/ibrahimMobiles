"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import type { WebVitalMetric, VitalRating, AnalyticsEventType } from "@store/db";

const SESSION_KEY = "_im_sid";
const VISITOR_KEY = "_im_vid";

function getSessionId(): string {
	if (typeof window === "undefined") return "";
	try {
		let sid = sessionStorage.getItem(SESSION_KEY);
		if (!sid) {
			sid = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
			sessionStorage.setItem(SESSION_KEY, sid);
		}
		return sid;
	} catch {
		return `s_anon_${Date.now()}`;
	}
}

function getVisitorId(): string {
	if (typeof window === "undefined") return "";
	try {
		let vid = localStorage.getItem(VISITOR_KEY);
		if (!vid) {
			vid = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
			localStorage.setItem(VISITOR_KEY, vid);
		}
		return vid;
	} catch {
		return "";
	}
}

type TelemetryEvent = Record<string, unknown>;

/** Server accepts at most 50 events per request (`/api/telemetry`). */
const MAX_BATCH = 50;
/** Flush early if a long session piles up events without ever hiding. */
const EAGER_FLUSH_AT = 30;
/** Fraction of page loads that report Core Web Vitals. */
const WEB_VITALS_SAMPLE_RATE = 0.1;

const queue: TelemetryEvent[] = [];
let flushListenersBound = false;
let vitalsSampled: boolean | null = null;

function isVitalsSampled(): boolean {
	if (vitalsSampled === null) {
		vitalsSampled = Math.random() < WEB_VITALS_SAMPLE_RATE;
	}
	return vitalsSampled;
}

function postBatch(events: TelemetryEvent[]) {
	const data = JSON.stringify({ events });
	if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
		const blob = new Blob([data], { type: "application/json" });
		if (navigator.sendBeacon("/api/telemetry", blob)) return;
	}

	void fetch("/api/telemetry", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: data,
		keepalive: true,
	}).catch(() => {
		// Telemetry is silent and non-blocking
	});
}

/** Send everything queued as one beacon per ≤50 events. */
function flushTelemetry() {
	while (queue.length > 0) {
		postBatch(queue.splice(0, MAX_BATCH));
	}
}

function bindFlushListeners() {
	if (flushListenersBound || typeof window === "undefined") return;
	flushListenersBound = true;
	document.addEventListener("visibilitychange", () => {
		// Microtask: runs after every other `visibilitychange` listener (e.g. the
		// page-duration event below) has queued, so one hide = one beacon.
		if (document.visibilityState === "hidden") queueMicrotask(flushTelemetry);
	});
	window.addEventListener("pagehide", flushTelemetry);
}

/** Queue an event; the batch goes out on tab hide / page unload. */
function sendTelemetry(payload: TelemetryEvent) {
	if (typeof window === "undefined") return;
	bindFlushListeners();
	queue.push(payload);
	if (queue.length >= EAGER_FLUSH_AT) {
		flushTelemetry();
	}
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
