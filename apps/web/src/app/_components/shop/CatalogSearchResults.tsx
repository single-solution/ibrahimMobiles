import { Suspense } from "react";
import Link from "next/link";

import { logger } from "@store/shared";

import { ShopIntroHero } from "@/app/_components/shop/ShopIntroHero";
import { ShopProductsAreaFallback } from "@/components/shared/ShopListingSkeleton";
import { ShopProductFeed } from "@/components/shared/ShopProductFeed";
import { SearchConversionBeacon } from "@/components/telemetry/ConversionBeacons";
import { catalogRootHref } from "@/lib/catalog/productPaths";
import { getProductsPageCached } from "@/lib/core/cached";

const SEARCH_PAGE_SIZE = 24;

/**
 * Global search results (`/?q=…`, via the `/_search` rewrite) and the empty
 * store "browse all" fallback on `/`.
 */
export function CatalogSearchResults({ query, requestedPage }: { query: string; requestedPage: number }) {
	return (
		<>
			<ShopIntroHero />
			<div className="mx-auto w-full max-w-[1440px] px-4 pb-24 pt-2 md:px-6 md:pb-16 md:pt-4 lg:px-8">
				<h1 className="sr-only">{query ? `Search results for “${query}”` : "Shop all products"}</h1>
				{query && requestedPage === 1 ? <SearchConversionBeacon query={query} /> : null}
				<Suspense fallback={<ShopProductsAreaFallback />}>
					<SearchResultsList query={query} requestedPage={requestedPage} />
				</Suspense>
			</div>
		</>
	);
}

async function SearchResultsList({ query, requestedPage }: { query: string; requestedPage: number }) {
	let page: Awaited<ReturnType<typeof getProductsPageCached>>;
	try {
		page = await getProductsPageCached({
			search: query,
			limit: SEARCH_PAGE_SIZE,
			page: requestedPage,
			sort: "newest",
		});
	} catch (error) {
		logger.error({ error, query }, "catalog: search results load failed, rendering empty state this render");
		page = { products: [], total: 0, page: 1, pageSize: SEARCH_PAGE_SIZE, pageCount: 1 };
	}

	if (page.products.length === 0) {
		return <EmptySearchState />;
	}

	return (
		<div className="cv-auto-lg mt-4">
			<ShopProductFeed initialPage={page} categoryLabel="results" apiParams={{}} showResultsCount gridClassName="grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5 lg:grid-cols-4" />
		</div>
	);
}

function EmptySearchState() {
	return (
		<div className="reveal mt-8 rounded-[var(--radius-lg)] border border-dashed border-[var(--color-ink-200)] bg-[var(--color-surface-muted)] px-5 py-12 text-center">
			<p className="text-sm font-semibold text-[var(--color-ink-900)]">No matching products found.</p>
			<Link
				href={catalogRootHref()}
				className="tap mt-4 inline-flex rounded-[var(--radius-full)] bg-[var(--color-accent-500)] px-4 py-2 text-sm font-semibold text-[var(--color-ink-900)] hover:bg-[var(--color-accent-600)]"
			>
				Browse all products
			</Link>
		</div>
	);
}
