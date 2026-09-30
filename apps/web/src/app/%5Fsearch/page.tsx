import type { Metadata } from "next";

import { CatalogSearchResults } from "@/app/_components/shop/CatalogSearchResults";
import { getStoreSettingsCached } from "@/lib/core/cached";

/**
 * Global search results for `/?q=<term>` (and the legacy `/?query=<term>`).
 *
 * The browser URL stays `/?q=…`: `next.config.ts` rewrites `/` → `/_search`
 * when a `q`/`query` param is present, so the catalog root itself can be a
 * static (ISR) redirect. Search is inherently per-query, so this route is
 * dynamic; results are deduped per render only (free-text keys are never
 * written to the cross-request data cache).
 */
export const dynamic = "force-dynamic";

interface CatalogSearchPageProps {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ searchParams }: CatalogSearchPageProps): Promise<Metadata> {
	const [{ siteName }, params] = await Promise.all([getStoreSettingsCached(), searchParams]);
	const query = normaliseQuery(params.q ?? params.query);
	if (query) {
		return {
			title: `Search: ${query}`,
			description: `Search results for "${query}" at ${siteName}.`,
			// Internal search result pages are thin/duplicate content.
			robots: { index: false, follow: true },
		};
	}
	return {
		title: "Shop",
		description: `Browse ${siteName} by category. Every item graded by condition.`,
		// Only reachable by typing `/_search` directly — never index it.
		robots: { index: false, follow: true },
	};
}

export default async function CatalogSearchPage({ searchParams }: CatalogSearchPageProps) {
	const params = await searchParams;
	const query = normaliseQuery(params.q ?? params.query);
	return <CatalogSearchResults query={query} requestedPage={normalisePage(params.page)} />;
}

function normaliseQuery(value: string | string[] | undefined): string {
	const raw = Array.isArray(value) ? value[0] : value;
	return (raw ?? "").trim().slice(0, 100);
}

function normalisePage(value: string | string[] | undefined): number {
	const raw = Array.isArray(value) ? value[0] : value;
	const parsed = Number.parseInt(raw ?? "", 10);
	return Number.isFinite(parsed) && parsed > 1 ? parsed : 1;
}
