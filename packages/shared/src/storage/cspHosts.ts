/**
 * Storage origins for the Content-Security-Policy (`img-src`, `media-src`,
 * and admin `connect-src` for direct uploads), derived from env at build /
 * boot time. Imported by both `next.config.ts` files via
 * `@store/shared/storageCspHosts` — keep it dependency-free.
 *
 * - When storage is configured in env (`AWS_S3_PUBLIC_URL_BASE`,
 *   `AWS_S3_ENDPOINT`, `AWS_S3_BUCKET` + `AWS_S3_REGION`), only those exact
 *   origins are allowed.
 * - When it isn't (storage configured only in Admin → Integrations, which a
 *   build can't read), fall back to the common S3-compatible provider
 *   wildcards so uploaded media keeps loading. Set the env vars to tighten.
 * - `CSP_EXTRA_MEDIA_HOSTS` (comma-separated origins) is always appended,
 *   e.g. a second CDN.
 */

/** Broad S3-compatible provider hosts used only when no storage env is set. */
const PROVIDER_WILDCARD_HOSTS = ["https://*.amazonaws.com", "https://*.r2.dev", "https://*.r2.cloudflarestorage.com", "https://*.cloudflarestorage.com"] as const;

/** `https://host[:port]` origin of a URL-ish env value, or null. */
function originOf(value: string | undefined): string | null {
	const trimmed = value?.trim();
	if (!trimmed) {
		return null;
	}
	try {
		const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
		return url.hostname ? `${url.protocol}//${url.host}` : null;
	} catch {
		return null;
	}
}

function extraHosts(): string[] {
	return (process.env.CSP_EXTRA_MEDIA_HOSTS ?? "")
		.split(",")
		.map((entry) => originOf(entry))
		.filter((entry): entry is string => Boolean(entry));
}

/** Bucket API origin: the custom endpoint (path-style R2 / MinIO) or the AWS virtual-hosted bucket host. */
function bucketApiHost(): string | null {
	const endpoint = originOf(process.env.AWS_S3_ENDPOINT);
	if (endpoint) {
		return endpoint;
	}
	const bucket = process.env.AWS_S3_BUCKET?.trim();
	const region = process.env.AWS_S3_REGION?.trim();
	return bucket && region ? `https://${bucket}.s3.${region}.amazonaws.com` : null;
}

function withFallbackAndExtras(explicit: Array<string | null>): string[] {
	const hosts = new Set(explicit.filter((host): host is string => Boolean(host)));
	if (hosts.size === 0) {
		PROVIDER_WILDCARD_HOSTS.forEach((host) => hosts.add(host));
	}
	extraHosts().forEach((host) => hosts.add(host));
	return [...hosts];
}

/** Origins media is served from (`img-src` / `media-src`). */
export function storageMediaCspHosts(): string[] {
	return withFallbackAndExtras([originOf(process.env.AWS_S3_PUBLIC_URL_BASE), bucketApiHost()]);
}

/** Origins the browser uploads to with presigned URLs (admin `connect-src`). */
export function storageUploadCspHosts(): string[] {
	return withFallbackAndExtras([bucketApiHost()]);
}

/** Hostnames (no scheme / port) for `images.remotePatterns`, wildcards preserved. */
export function storageRemoteHostnames(): string[] {
	return storageMediaCspHosts().map((origin) => origin.replace(/^https?:\/\//, "").replace(/:\d+$/, ""));
}
