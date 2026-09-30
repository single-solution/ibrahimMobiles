import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { getCategoriesCached, getCategoryBySlugCached } from "@/lib/core/cached";
import { resolveCategoryRedirect } from "@/lib/seo/urlRedirects";

import { buildCategoryMetadata, CategoryIntroHero, CategoryListing, ComingSoon, NO_SEARCH_PARAMS } from "./_components/categoryListing";

/**
 * Category listing page at `/<categorySlug>` — **static (ISR)**.
 *
 * Deliberately never reads `searchParams`: the unfiltered first page is
 * prerendered and served from the CDN. Filter toggles are soft navigations
 * that land here too, and the client resolves them via `/api/products` +
 * `/api/facets`. Document loads of filtered URLs are rewritten to the
 * dynamic `/_listing/<category>` variant in `next.config.ts` so crawlers get
 * server-rendered filtered HTML + metadata. See `_components/categoryListing`.
 *
 * Freshness: every read is tagged (`storefront` / `catalog` / `settings` /
 * `offers`); admin edits call `POST /api/revalidate`, which expires the tags
 * and therefore this page. `revalidate` is only the safety net.
 */
export const revalidate = 3600;

/** Pre-build active category listings at deploy so first visitors skip cold ISR. */
export async function generateStaticParams() {
	try {
		const categories = await getCategoriesCached();
		return categories.filter((category) => category.isActive).map((category) => ({ category: category.slug }));
	} catch {
		return [];
	}
}

interface CategoryPageProps {
	params: Promise<{ category: string }>;
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
	const { category } = await params;
	const meta = await getCategoryBySlugCached(category);
	if (!meta || meta.slug !== category) {
		// Crawlers get blocking metadata: redirect / 404 here yields a real status code.
		await redirectOrNotFound(category, meta?.slug);
	}
	return buildCategoryMetadata(meta, NO_SEARCH_PARAMS);
}

/** Mis-cased (`/MOBILES`) or renamed (`previousSlugs`) category → 308 to the live URL; else 404. */
async function redirectOrNotFound(category: string, liveSlug?: string): Promise<never> {
	const current = liveSlug ?? (await resolveCategoryRedirect(category));
	if (current) {
		permanentRedirect(`/${current}`);
	}
	notFound();
}

export default async function CategoryPage({ params }: CategoryPageProps) {
	const { category } = await params;
	const meta = await getCategoryBySlugCached(category);

	if (!meta || meta.slug !== category) {
		return redirectOrNotFound(category, meta?.slug);
	}

	return (
		<>
			<CategoryIntroHero />
			{meta.isActive ? <CategoryListing meta={meta} rawSearchParams={NO_SEARCH_PARAMS} /> : <ComingSoon meta={meta} />}
		</>
	);
}
