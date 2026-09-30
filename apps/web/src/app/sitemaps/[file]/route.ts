/**
 * `GET /sitemaps/{static|categories|surfaces|products-N}.xml` — typed child
 * sitemaps listed by the `/sitemap.xml` index. Unknown names 404.
 */
import { logger, serializeSitemapUrlset } from "@store/shared";

import { parseSitemapFileName, sitemapEntriesFor } from "@/lib/seo/sitemapFiles";

export const revalidate = 3600;

export function generateStaticParams() {
	return [{ file: "static.xml" }, { file: "categories.xml" }, { file: "surfaces.xml" }, { file: "products-1.xml" }];
}

const HEADERS = {
	"Content-Type": "application/xml; charset=utf-8",
	"Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
};

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
	const { file } = await params;
	const name = parseSitemapFileName(file);
	if (!name || !file.endsWith(".xml")) {
		return new Response("Not found", { status: 404 });
	}
	try {
		const entries = await sitemapEntriesFor(name);
		if (!entries) {
			return new Response("Not found", { status: 404 });
		}
		return new Response(serializeSitemapUrlset(entries), { headers: HEADERS });
	} catch (error) {
		// Build-time (no Mongo) or transient failure: valid empty urlset beats a 500.
		logger.error({ error, file }, "sitemap: child generation failed");
		return new Response(serializeSitemapUrlset([]), { headers: { ...HEADERS, "Cache-Control": "public, max-age=0, s-maxage=60" } });
	}
}
