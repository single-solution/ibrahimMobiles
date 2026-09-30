/**
 * Courier list + tracking links (client-safe).
 *
 * The list is a store setting (`couriersJson`, Settings → Delivery) so the
 * admin can add couriers or fix a tracking URL without a deploy. Each
 * courier has a tracking URL template with a `{{tracking}}` token that is
 * replaced with the (URL-encoded) tracking number.
 *
 * The seeded URLs are best-effort starting points — courier sites change
 * their tracking pages, so the admin UI flags them "verify before use".
 */

import { slugify } from "./slug";

export interface CourierOption {
	/** Display name, e.g. `TCS`. */
	name: string;
	/** Stable id stored on orders (`Order.courier`). */
	slug: string;
	/** Tracking page URL with `{{tracking}}`, e.g. `https://courier.example/track?cn={{tracking}}`. Empty = no link. */
	trackingUrlTemplate: string;
}

export const COURIER_TRACKING_TOKEN = "{{tracking}}";
export const MAX_COURIERS = 30;
const COURIER_NAME_MAX_CHARS = 60;
const COURIER_SLUG_MAX_CHARS = 40;
const COURIER_URL_MAX_CHARS = 300;
export const TRACKING_NUMBER_MAX_CHARS = 80;

/** Seed list for Pakistani couriers — URLs must be verified by the store before relying on them. */
export const DEFAULT_COURIERS: readonly CourierOption[] = [
	{ name: "TCS", slug: "tcs", trackingUrlTemplate: "https://www.tcsexpress.com/track/{{tracking}}" },
	{ name: "Leopards Courier", slug: "leopards", trackingUrlTemplate: "https://www.leopardscourier.com/tracking?cn={{tracking}}" },
	{ name: "PostEx", slug: "postex", trackingUrlTemplate: "https://postex.pk/tracking?cn={{tracking}}" },
	{ name: "Trax", slug: "trax", trackingUrlTemplate: "https://trax.pk/tracking?tracking_number={{tracking}}" },
	{ name: "M&P", slug: "mp", trackingUrlTemplate: "https://www.mulphilog.com/tracking/{{tracking}}" },
	{ name: "Call Courier", slug: "call-courier", trackingUrlTemplate: "https://callcourier.com.pk/tracking/?tc={{tracking}}" },
];

export const DEFAULT_COURIERS_JSON = JSON.stringify(DEFAULT_COURIERS);

function isSafeTrackingTemplate(template: string): boolean {
	if (!template) {
		return true;
	}
	try {
		const url = new URL(template.replace(COURIER_TRACKING_TOKEN, "0"));
		return url.protocol === "https:" && !url.username && !url.password;
	} catch {
		return false;
	}
}

function normaliseCourier(raw: unknown): CourierOption | null {
	if (!raw || typeof raw !== "object") {
		return null;
	}
	const record = raw as Record<string, unknown>;
	const name = typeof record.name === "string" ? record.name.trim().slice(0, COURIER_NAME_MAX_CHARS) : "";
	if (!name) {
		return null;
	}
	const slugSource = typeof record.slug === "string" && record.slug.trim() ? record.slug : name;
	const slug = slugify(slugSource, COURIER_SLUG_MAX_CHARS);
	if (!slug) {
		return null;
	}
	const template = typeof record.trackingUrlTemplate === "string" ? record.trackingUrlTemplate.trim().slice(0, COURIER_URL_MAX_CHARS) : "";
	return { name, slug, trackingUrlTemplate: isSafeTrackingTemplate(template) ? template : "" };
}

/** Parse the stored JSON list. Blank / malformed → the seeded defaults; invalid rows and duplicate slugs are dropped. */
export function parseCourierList(json: string | undefined): CourierOption[] {
	let parsed: unknown;
	try {
		parsed = json?.trim() ? JSON.parse(json) : undefined;
	} catch {
		parsed = undefined;
	}
	if (!Array.isArray(parsed)) {
		return DEFAULT_COURIERS.map((courier) => ({ ...courier }));
	}
	const seen = new Set<string>();
	const list: CourierOption[] = [];
	for (const entry of parsed.slice(0, MAX_COURIERS)) {
		const courier = normaliseCourier(entry);
		if (courier && !seen.has(courier.slug)) {
			seen.add(courier.slug);
			list.push(courier);
		}
	}
	return list;
}

/** Validate an admin-edited list before saving. Returns an error message or null. */
export function validateCourierList(list: unknown): string | null {
	if (!Array.isArray(list)) {
		return "Couriers must be a list.";
	}
	if (list.length > MAX_COURIERS) {
		return `At most ${MAX_COURIERS} couriers.`;
	}
	const slugs = new Set<string>();
	for (const entry of list) {
		const courier = normaliseCourier(entry);
		if (!courier) {
			return "Every courier needs a name.";
		}
		if (slugs.has(courier.slug)) {
			return `Two couriers share the id "${courier.slug}".`;
		}
		slugs.add(courier.slug);
		const template = typeof (entry as Record<string, unknown>).trackingUrlTemplate === "string" ? ((entry as Record<string, unknown>).trackingUrlTemplate as string).trim() : "";
		if (template && !isSafeTrackingTemplate(template)) {
			return `Tracking URL for ${courier.name} must be an https:// link.`;
		}
		if (template && !template.includes(COURIER_TRACKING_TOKEN)) {
			return `Tracking URL for ${courier.name} must contain ${COURIER_TRACKING_TOKEN}.`;
		}
	}
	return null;
}

/** Canonical JSON for storage (normalised rows only). */
export function serializeCourierList(list: readonly CourierOption[]): string {
	return JSON.stringify(list.map((courier) => normaliseCourier(courier)).filter((courier): courier is CourierOption => courier !== null));
}

export function findCourier(list: readonly CourierOption[], slug: string | undefined): CourierOption | undefined {
	if (!slug) {
		return undefined;
	}
	return list.find((courier) => courier.slug === slug);
}

/** Tracking page for a number, or `""` when the courier has no (safe) template or there is no number. */
export function buildTrackingUrl(template: string | undefined, trackingNumber: string | undefined): string {
	const number = trackingNumber?.trim();
	const pattern = template?.trim();
	if (!number || !pattern || !pattern.includes(COURIER_TRACKING_TOKEN) || !isSafeTrackingTemplate(pattern)) {
		return "";
	}
	return pattern.split(COURIER_TRACKING_TOKEN).join(encodeURIComponent(number));
}

export interface ResolvedOrderTracking {
	courierSlug?: string;
	courierName?: string;
	trackingNumber?: string;
	trackingUrl?: string;
}

/** Courier name + tracking link for an order, tolerating a courier that was later removed from the list. */
export function resolveOrderTracking(list: readonly CourierOption[], courierSlug: string | undefined, trackingNumber: string | undefined): ResolvedOrderTracking {
	const courier = findCourier(list, courierSlug);
	const number = trackingNumber?.trim() || undefined;
	const trackingUrl = courier ? buildTrackingUrl(courier.trackingUrlTemplate, number) : "";
	return {
		courierSlug: courierSlug || undefined,
		courierName: courier?.name ?? (courierSlug ? courierSlug : undefined),
		trackingNumber: number,
		trackingUrl: trackingUrl || undefined,
	};
}
