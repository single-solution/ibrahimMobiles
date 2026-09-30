/**
 * First-party telemetry queue (`/api/telemetry`): events batch in memory and
 * go out as one beacon per ≤50 on tab hide / page unload. Shared by page-view
 * / web-vitals tracking and the conversion dispatcher. Browser-only.
 */

const SESSION_KEY = "_im_sid";
const VISITOR_KEY = "_im_vid";

export function getSessionId(): string {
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

export function getVisitorId(): string {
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

export type TelemetryEvent = Record<string, unknown>;

/** Server accepts at most 20 events per request (`TELEMETRY_MAX_EVENTS` in `/api/telemetry`) — larger batches were silently truncated. */
const MAX_BATCH = 20;
/** Flush early if a long session piles up events without ever hiding. */
const EAGER_FLUSH_AT = 15;

const queue: TelemetryEvent[] = [];
let flushListenersBound = false;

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

/** Send everything queued as one beacon per ≤20 events. */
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
export function sendTelemetry(payload: TelemetryEvent) {
	if (typeof window === "undefined") return;
	bindFlushListeners();
	queue.push(payload);
	if (queue.length >= EAGER_FLUSH_AT) {
		flushTelemetry();
	}
}
