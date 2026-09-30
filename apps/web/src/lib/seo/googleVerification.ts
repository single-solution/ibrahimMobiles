/**
 * Lightweight reader for the `seo.googleSiteVerification` Setting. The
 * value is emitted in the root layout as a `<meta name="google-site-
 * verification" ...>` tag (via Next.js `metadata.verification.google`),
 * so Google can verify domain ownership without an HTML upload.
 *
 * Reads the same merged, cached settings entry as `seoSettings.ts`, so the
 * layout's verification tags cost no extra data-cache read.
 */

import { logger } from "@store/shared";

import { getStorefrontSettingDocsCached } from "@/lib/core/cached";

export interface EngineVerifications {
	google?: string;
	bing?: string;
	yandex?: string;
	facebook?: string;
}

function trimmedString(value: unknown): string | undefined {
	return typeof value === "string" ? value.trim() || undefined : undefined;
}

/** Derived from the shared cached settings entry (1h, `settings` tag). */
async function loadVerifications(): Promise<EngineVerifications> {
	try {
		const docs = await getStorefrontSettingDocsCached();
		const map = new Map(docs.map((d) => [d.key, d.value]));
		return {
			google: trimmedString(map.get("seo.googleSiteVerification")),
			bing: trimmedString(map.get("seo.bingSiteVerification")),
			yandex: trimmedString(map.get("seo.yandexSiteVerification")),
			facebook: trimmedString(map.get("seo.facebookDomainVerification")),
		};
	} catch (error) {
		logger.error({ error }, "seo-verification: load failed, skipping tags");
		return {};
	}
}

export async function getGoogleSiteVerification(): Promise<string | null> {
	const verifications = await loadVerifications();
	return verifications.google ?? null;
}

export async function getAllEngineVerifications(): Promise<EngineVerifications> {
	return loadVerifications();
}
