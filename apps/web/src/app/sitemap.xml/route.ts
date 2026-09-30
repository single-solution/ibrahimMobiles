/**
 * `GET /sitemap.xml` — sitemap **index** (see `lib/seo/sitemapFiles.ts`).
 * robots.txt references it; submit this one URL in Search Console and Bing
 * Webmaster Tools.
 */
import { serializeSitemapIndex } from "@store/shared";

import { sitemapIndexEntries } from "@/lib/seo/sitemapFiles";

export const revalidate = 3600;

export async function GET() {
	const xml = serializeSitemapIndex(await sitemapIndexEntries());
	return new Response(xml, {
		headers: {
			"Content-Type": "application/xml; charset=utf-8",
			"Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
		},
	});
}
