/**
 * Post-auth redirect sanitiser shared by the storefront and admin sign-in
 * flows. Accepts only same-origin relative paths; everything else (absolute
 * URLs, protocol-relative `//evil`, backslash tricks like `/\evil.com`,
 * control characters) collapses to `fallback`.
 *
 * `disallowPrefixes` rejects paths that would loop (e.g. back to sign-in).
 *
 * Dependency-free on purpose: the storefront's edge-safe `authConfig.ts`
 * imports this file directly rather than through the pino-carrying barrel.
 */
export function safeRedirectPath(next: unknown, fallback = "/", options: { disallowPrefixes?: readonly string[] } = {}): string {
	if (typeof next !== "string") return fallback;
	const raw = next.trim();
	if (!raw || raw.length > 2048) return fallback;
	if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
	if (raw.includes("\\")) return fallback;
	// eslint-disable-next-line no-control-regex -- rejecting control chars is the point
	if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;
	try {
		const base = "http://x";
		const url = new URL(raw, base);
		if (url.origin !== base) return fallback;
		const path = `${url.pathname}${url.search}${url.hash}`;
		if (options.disallowPrefixes?.some((prefix) => url.pathname.startsWith(prefix))) return fallback;
		return path;
	} catch {
		return fallback;
	}
}
