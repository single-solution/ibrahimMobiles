import { badRequest, ok, parseBody, PER_MINUTE_WINDOW_MS } from "@store/shared";
import {
	ANALYTICS_EVENT_TYPES,
	AnalyticsEvent,
	connectDB,
	VITAL_RATINGS,
	WEB_VITAL_METRICS,
	type AnalyticsEventType,
	type DeviceType,
	type VitalRating,
	type WebVitalMetric,
} from "@store/db";
import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";

export const dynamic = "force-dynamic";

const TELEMETRY_PER_MINUTE = 180;
/** Beacon batches are tiny; anything bigger is abuse. */
const TELEMETRY_MAX_BODY_BYTES = 32_000;
const TELEMETRY_MAX_EVENTS = 20;
/** `eventData` is dropped (not truncated) when its JSON exceeds this. */
const EVENT_DATA_MAX_JSON_CHARS = 2_000;
const PATH_MAX_CHARS = 500;
const TITLE_MAX_CHARS = 300;
const REFERRER_MAX_CHARS = 500;
const ID_MAX_CHARS = 64;
const EVENT_NAME_MAX_CHARS = 64;
const MAX_DURATION_MS = 86_400_000;

/** Wire shape — every field is untrusted until coerced below. */
interface TelemetryPayload {
	eventType?: unknown;
	path?: unknown;
	title?: unknown;
	referrer?: unknown;
	sessionId?: unknown;
	visitorId?: unknown;
	vitalMetric?: unknown;
	vitalValue?: unknown;
	vitalRating?: unknown;
	durationMs?: unknown;
	eventName?: unknown;
	eventData?: unknown;
}

function isOneOf<T extends string>(allowed: readonly T[], value: unknown): value is T {
	return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

function boundedString(value: unknown, maxChars: number): string | undefined {
	return typeof value === "string" ? value.slice(0, maxChars) : undefined;
}

function finiteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Plain-object `eventData` whose JSON fits the cap; anything else is dropped. */
function boundedEventData(value: unknown): Record<string, unknown> | undefined {
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return undefined;
	}
	try {
		const json = JSON.stringify(value);
		return json.length <= EVENT_DATA_MAX_JSON_CHARS ? (JSON.parse(json) as Record<string, unknown>) : undefined;
	} catch {
		return undefined;
	}
}

function parseUserAgent(ua: string): { device: DeviceType; browser: string; os: string } {
	const lower = ua.toLowerCase();

	// Device
	let device: DeviceType = "desktop";
	if (/(tablet|ipad|playbook|silk)|(android(?!.*mobi))/i.test(lower)) {
		device = "tablet";
	} else if (/Mobile|Android|iP(hone|od)|IEMobile|BlackBerry|Kindle|Silk-Accelerated|(hpw|web)OS|Opera M(obi|ini)/.test(ua)) {
		device = "mobile";
	}

	// Browser
	let browser = "other";
	if (lower.includes("edg/")) browser = "Edge";
	else if (lower.includes("chrome") && !lower.includes("chromium")) browser = "Chrome";
	else if (lower.includes("safari") && !lower.includes("chrome")) browser = "Safari";
	else if (lower.includes("firefox")) browser = "Firefox";
	else if (lower.includes("opera") || lower.includes("opr/")) browser = "Opera";

	// OS
	let os = "other";
	if (lower.includes("iphone") || lower.includes("ipad") || lower.includes("ipod")) os = "iOS";
	else if (lower.includes("android")) os = "Android";
	else if (lower.includes("windows")) os = "Windows";
	else if (lower.includes("mac os") || lower.includes("macintosh")) os = "macOS";
	else if (lower.includes("linux")) os = "Linux";

	return { device, browser, os };
}

export async function POST(request: Request) {
	const limited = await enforcePublicRateLimit(request, {
		scope: "storefront-telemetry",
		max: TELEMETRY_PER_MINUTE,
		windowMs: PER_MINUTE_WINDOW_MS,
	});
	if (limited) {
		return limited;
	}

	const body = await parseBody<TelemetryPayload | { events?: unknown }>(request, { maxBytes: TELEMETRY_MAX_BODY_BYTES });
	if (body instanceof Response) {
		return body;
	}
	if (!body || typeof body !== "object") {
		return badRequest("Invalid telemetry payload.");
	}

	const rawEvents: unknown[] = "events" in body && Array.isArray(body.events) ? body.events : [body];
	if (rawEvents.length === 0) {
		return badRequest("No events provided.");
	}

	const ua = request.headers.get("user-agent") ?? "";
	// Optional edge geo headers (Vercel, Cloudflare). Hosts without them just
	// record no location — analytics shows "Unknown".
	const rawCity = request.headers.get("x-vercel-ip-city") ?? request.headers.get("cf-ipcity");
	const rawRegion = request.headers.get("x-vercel-ip-country-region");
	const country = request.headers.get("x-vercel-ip-country") ?? request.headers.get("cf-ipcountry") ?? undefined;

	let city: string | undefined = undefined;
	if (rawCity) {
		try {
			city = decodeURIComponent(rawCity);
		} catch {
			city = rawCity;
		}
	}

	const region = rawRegion || undefined;
	const { device, browser, os } = parseUserAgent(ua);

	await connectDB();

	const validEvents = rawEvents
		.slice(0, TELEMETRY_MAX_EVENTS)
		.filter((e): e is TelemetryPayload => Boolean(e) && typeof e === "object")
		.filter((e) => typeof e.path === "string" && e.path.length > 0 && typeof e.sessionId === "string" && e.sessionId.length > 0)
		.map((e) => {
			const eventType: AnalyticsEventType = isOneOf(ANALYTICS_EVENT_TYPES, e.eventType) ? e.eventType : "page_view";
			const vitalMetric: WebVitalMetric | undefined = isOneOf(WEB_VITAL_METRICS, e.vitalMetric) ? e.vitalMetric : undefined;
			const vitalRating: VitalRating | undefined = isOneOf(VITAL_RATINGS, e.vitalRating) ? e.vitalRating : undefined;
			const durationMs = finiteNumber(e.durationMs);
			return {
				eventType,
				path: String(e.path).slice(0, PATH_MAX_CHARS),
				title: boundedString(e.title, TITLE_MAX_CHARS),
				referrer: boundedString(e.referrer, REFERRER_MAX_CHARS),
				sessionId: String(e.sessionId).slice(0, ID_MAX_CHARS),
				visitorId: boundedString(e.visitorId, ID_MAX_CHARS),
				device,
				browser,
				os,
				country,
				city,
				region,
				vitalMetric,
				vitalValue: finiteNumber(e.vitalValue),
				vitalRating,
				durationMs: durationMs !== undefined ? Math.min(Math.max(durationMs, 0), MAX_DURATION_MS) : 0,
				eventName: boundedString(e.eventName, EVENT_NAME_MAX_CHARS),
				eventData: boundedEventData(e.eventData),
			};
		});

	if (validEvents.length > 0) {
		try {
			await AnalyticsEvent.insertMany(validEvents, { ordered: false });
		} catch {
			// Best-effort ingestion
		}
	}

	return ok({ accepted: true, count: validEvents.length });
}
