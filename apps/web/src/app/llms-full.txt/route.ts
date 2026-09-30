/**
 * `GET /llms-full.txt` — every in-stock public product with price range,
 * grades and canonical URL, grouped by category, for AI answer engines.
 * Uses the same public-visibility query as the Merchant feed (active,
 * non-archived, visible category/brand). Static + revalidated hourly.
 */
import { logger } from "@store/shared";

import { getStorefrontBaseUrl } from "@/lib/core/baseUrl";
import { getCategoriesCached, getGradesCached, getStoreSettingsCached } from "@/lib/core/cached";
import { getAllPublicProductsForFeed } from "@/lib/core/queries";
import { buildLlmsFullTxt } from "@/lib/seo/llmsText";
import { getSeoSettings } from "@/lib/seo/seoSettings";

export const revalidate = 3600;

export async function GET() {
	const [store, seo, categories, grades, baseUrl, products] = await Promise.all([
		getStoreSettingsCached(),
		getSeoSettings(),
		getCategoriesCached().catch(() => []),
		getGradesCached().catch(() => []),
		getStorefrontBaseUrl(),
		getAllPublicProductsForFeed().catch((error: unknown) => {
			logger.error({ error }, "llms-full: product load failed");
			return [];
		}),
	]);
	const body = buildLlmsFullTxt({ baseUrl, storeName: seo.seoStoreName.trim() || store.siteName, store, categories, grades, products });
	return new Response(body, {
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
			"X-Robots-Tag": "noindex",
		},
	});
}
