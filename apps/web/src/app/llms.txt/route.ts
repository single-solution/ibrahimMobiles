/**
 * `GET /llms.txt` — site summary for AI search / answer engines (GEO).
 * Static + revalidated hourly (and on `catalog` / `settings` tag busts via
 * the cached reads). All facts come from admin settings — see `lib/seo/llmsText.ts`.
 */
import { getStorefrontBaseUrl } from "@/lib/core/baseUrl";
import { getCategoriesCached, getGradesCached, getStoreSettingsCached } from "@/lib/core/cached";
import { buildLlmsTxt } from "@/lib/seo/llmsText";
import { getSeoSettings } from "@/lib/seo/seoSettings";

export const revalidate = 3600;

export async function GET() {
	const [store, seo, categories, grades, baseUrl] = await Promise.all([
		getStoreSettingsCached(),
		getSeoSettings(),
		getCategoriesCached().catch(() => []),
		getGradesCached().catch(() => []),
		getStorefrontBaseUrl(),
	]);
	const body = buildLlmsTxt({ baseUrl, storeName: seo.seoStoreName.trim() || store.siteName, store, categories, grades });
	return new Response(body, {
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
			"X-Robots-Tag": "noindex",
		},
	});
}
