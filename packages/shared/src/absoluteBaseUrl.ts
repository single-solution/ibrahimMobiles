/**
 * Validate an absolute `http(s)` base URL (e.g. `ADMIN_SITE_URL`, `AUTH_URL`)
 * for links sent out of band (password-reset email). Returns the origin +
 * path without a trailing slash, or `null` for relative / malformed /
 * non-http values — a relative link in an email is useless.
 */
export function parseAbsoluteBaseUrl(value: string | null | undefined): string | null {
	const trimmed = value?.trim();
	if (!trimmed) {
		return null;
	}
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return null;
	}
	if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password || url.search || url.hash) {
		return null;
	}
	return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}
