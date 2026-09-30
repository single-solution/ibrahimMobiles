/**
 * Correlation ID for logs.
 *
 * Most hosts and edges stamp every request with an id (and usually echo it in
 * the response headers, so a customer's screenshot / curl output can be
 * matched to a log line). `REQUEST_ID_HEADER` pins the one to trust; when it
 * is unset the first present header from `DEFAULT_REQUEST_ID_HEADERS` wins,
 * then a random UUID.
 */
type HeaderSource = Headers | Record<string, string | string[] | undefined>;

/** Common request-id headers: generic / nginx, Vercel, Cloudflare, AWS ALB, Fly.io. */
const DEFAULT_REQUEST_ID_HEADERS = ["x-request-id", "x-vercel-id", "cf-ray", "x-amzn-trace-id", "fly-request-id"] as const;

/** Longest id we accept from a header — anything bigger is noise or abuse. */
const MAX_REQUEST_ID_LENGTH = 200;

function readHeader(headers: HeaderSource, name: string): string | undefined {
	if (typeof (headers as Headers).get === "function") {
		return (headers as Headers).get(name) ?? undefined;
	}
	const value = (headers as Record<string, string | string[] | undefined>)[name];
	return Array.isArray(value) ? value[0] : value;
}

function requestIdHeaders(): readonly string[] {
	const configured = process.env.REQUEST_ID_HEADER?.trim().toLowerCase();
	return configured ? [configured] : DEFAULT_REQUEST_ID_HEADERS;
}

export function requestIdFrom(headers: HeaderSource): string {
	for (const name of requestIdHeaders()) {
		const candidate = readHeader(headers, name)?.trim();
		if (candidate && candidate.length <= MAX_REQUEST_ID_LENGTH) {
			return candidate;
		}
	}
	return globalThis.crypto.randomUUID();
}
