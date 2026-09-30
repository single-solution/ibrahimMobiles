/**
 * Correlation ID for logs. On Vercel every request already carries
 * `x-vercel-id` (also echoed back in the response headers, so a customer's
 * screenshot / curl output can be matched to a log line). Locally we fall
 * back to an incoming `x-request-id`, then a random id.
 */
type HeaderSource = Headers | Record<string, string | string[] | undefined>;

function readHeader(headers: HeaderSource, name: string): string | undefined {
	if (typeof (headers as Headers).get === "function") {
		return (headers as Headers).get(name) ?? undefined;
	}
	const value = (headers as Record<string, string | string[] | undefined>)[name];
	return Array.isArray(value) ? value[0] : value;
}

export function requestIdFrom(headers: HeaderSource): string {
	const candidate = readHeader(headers, "x-vercel-id") ?? readHeader(headers, "x-request-id");
	if (candidate && candidate.length <= 200) {
		return candidate;
	}
	return globalThis.crypto.randomUUID();
}
