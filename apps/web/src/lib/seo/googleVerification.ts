/**
 * Lightweight reader for the `seo.googleSiteVerification` Setting. The
 * value is emitted in the root layout as a `<meta name="google-site-
 * verification" ...>` tag (via Next.js `metadata.verification.google`),
 * so Google can verify domain ownership without an HTML upload.
 *
 * Kept separate from `seoSettings.ts` so the layout (which runs on every
 * request) can pull the verification token without forcing a fetch of
 * the larger SEO settings blob until a route actually needs it.
 */

import { unstable_cache } from "next/cache";

import { connectDB, Setting } from "@store/db";
import { logger } from "@store/shared";

import { STOREFRONT_CACHE_TAG } from "@/lib/core/cached";

interface RawSettingDoc {
	key: string;
	value: unknown;
}

const TTL_SECONDS = 60;

export interface EngineVerifications {
	google?: string;
	bing?: string;
	yandex?: string;
	facebook?: string;
}

const loadVerifications = unstable_cache(
	async (): Promise<EngineVerifications> => {
		try {
			await connectDB();
			const docs = await Setting.find({
				key: {
					$in: [
						"seo.googleSiteVerification",
						"seo.bingSiteVerification",
						"seo.yandexSiteVerification",
						"seo.facebookDomainVerification",
					],
				},
			})
				.select({ key: 1, value: 1 })
				.lean<RawSettingDoc[]>();

			const map = new Map(docs.map((d) => [d.key, d.value]));
			const google = typeof map.get("seo.googleSiteVerification") === "string" ? (map.get("seo.googleSiteVerification") as string).trim() : "";
			const bing = typeof map.get("seo.bingSiteVerification") === "string" ? (map.get("seo.bingSiteVerification") as string).trim() : "";
			const yandex = typeof map.get("seo.yandexSiteVerification") === "string" ? (map.get("seo.yandexSiteVerification") as string).trim() : "";
			const facebook = typeof map.get("seo.facebookDomainVerification") === "string" ? (map.get("seo.facebookDomainVerification") as string).trim() : "";

			return {
				google: google || undefined,
				bing: bing || undefined,
				yandex: yandex || undefined,
				facebook: facebook || undefined,
			};
		} catch (error) {
			logger.error({ error }, "seo-verification: load failed, skipping tags");
			return {};
		}
	},
	["seo-engine-verifications-v2"],
	{ revalidate: TTL_SECONDS, tags: [STOREFRONT_CACHE_TAG] },
);

export async function getGoogleSiteVerification(): Promise<string | null> {
	const verifications = await loadVerifications();
	return verifications.google ?? null;
}

export async function getAllEngineVerifications(): Promise<EngineVerifications> {
	return loadVerifications();
}
