/**
 * IndexNow (https://www.indexnow.org) — engine-agnostic URL change pings for
 * Bing, Yandex, Seznam, Naver, … (Google does not participate; it relies on
 * sitemap `lastmod`). Enabled only when `INDEXNOW_KEY` is set on BOTH apps:
 * the storefront serves the key file at `/indexnow-key.txt`, the admin
 * submits changed URLs after product/category mutations.
 *
 * Best-effort by design: never throws, short timeout, callers run it inside
 * `after()` so a slow endpoint can't delay an admin save.
 */

export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
/** Public path of the key file (served by the storefront). */
export const INDEXNOW_KEY_PATH = "/indexnow-key.txt";
/** Spec limit per POST. */
const MAX_URLS_PER_REQUEST = 10_000;
const REQUEST_TIMEOUT_MS = 5_000;

/** Spec: 8–128 chars of `a-z A-Z 0-9 -`. */
export function isValidIndexNowKey(key: string | undefined | null): key is string {
	return typeof key === "string" && /^[a-zA-Z0-9-]{8,128}$/.test(key);
}

export function readIndexNowKey(env: Record<string, string | undefined> = process.env): string | null {
	const key = env.INDEXNOW_KEY?.trim();
	return isValidIndexNowKey(key) ? key : null;
}

export interface IndexNowPayload {
	host: string;
	key: string;
	keyLocation: string;
	urlList: string[];
}

/**
 * Build the POST body: dedupes, drops URLs on other hosts (the spec rejects
 * a batch containing foreign hosts) and non-http(s) URLs. Returns null when
 * nothing is left to submit.
 */
export function buildIndexNowPayload(siteUrl: string, key: string, urls: ReadonlyArray<string>): IndexNowPayload | null {
	let origin: URL;
	try {
		origin = new URL(siteUrl);
	} catch {
		return null;
	}
	if (!/^https?:$/.test(origin.protocol) || origin.hostname === "localhost" || origin.hostname === "127.0.0.1") {
		return null;
	}
	const unique = new Set<string>();
	for (const raw of urls) {
		try {
			const url = new URL(raw, origin);
			if (url.host !== origin.host || !/^https?:$/.test(url.protocol)) continue;
			url.hash = "";
			unique.add(url.toString());
		} catch {
			// skip malformed
		}
	}
	if (unique.size === 0) {
		return null;
	}
	return {
		host: origin.host,
		key,
		keyLocation: `${origin.origin}${INDEXNOW_KEY_PATH}`,
		urlList: Array.from(unique).slice(0, MAX_URLS_PER_REQUEST),
	};
}

export interface IndexNowResult {
	submitted: number;
	status: number | null;
	skipped?: "no-key" | "no-urls";
	error?: string;
}

/** Submit changed URLs. No-op (skipped) without a valid `INDEXNOW_KEY`. */
export async function submitIndexNow(
	siteUrl: string,
	urls: ReadonlyArray<string>,
	options: { key?: string | null; fetchImpl?: typeof fetch; endpoint?: string } = {},
): Promise<IndexNowResult> {
	const key = options.key === undefined ? readIndexNowKey() : options.key;
	if (!isValidIndexNowKey(key)) {
		return { submitted: 0, status: null, skipped: "no-key" };
	}
	const payload = buildIndexNowPayload(siteUrl, key, urls);
	if (!payload) {
		return { submitted: 0, status: null, skipped: "no-urls" };
	}
	const fetchImpl = options.fetchImpl ?? fetch;
	try {
		const response = await fetchImpl(options.endpoint ?? INDEXNOW_ENDPOINT, {
			method: "POST",
			headers: { "Content-Type": "application/json; charset=utf-8" },
			body: JSON.stringify(payload),
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		return { submitted: payload.urlList.length, status: response.status };
	} catch (error) {
		return { submitted: 0, status: null, error: error instanceof Error ? error.message : String(error) };
	}
}
