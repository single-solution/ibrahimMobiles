import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { getCategoryBySlugCached } from "@/lib/core/cached";

import { buildCategoryMetadata, CategoryIntroHero, CategoryListing, ComingSoon, loadCategoryProducts, type RawSearchParams } from "@/app/[category]/_components/categoryListing";
import { parseFiltersFromSearchParams } from "@/lib/core";
import { classifyListingSurface } from "@store/shared";
import { resolveCategoryRedirect, toQueryString } from "@/lib/seo/urlRedirects";

/**
 * `/_listing/<category>` — **dynamic** variant of the category listing.
 *
 * Not linked anywhere: `next.config.ts` rewrites *document* requests for
 * `/<category>?brand=…|grade=…|min=…|max=…|stock=…|sort=…|page=…|q=…`
 * (requests without the `rsc` header) here, so crawlers and shared links
 * get server-rendered filtered HTML with exact SEO metadata (intent
 * surfaces, pagination, canonical, `noindex` for filter combos). The
 * browser URL stays `/<category>?…`. Direct hits on `/_listing/…` are
 * 308-redirected to the public URL in `next.config.ts` `redirects()`. Soft navigations always use the static
 * `app/[category]/page.tsx` and resolve filters client-side.
 */
export const dynamic = "force-dynamic";

interface ListingVariantPageProps {
	params: Promise<{ category: string }>;
	searchParams: Promise<RawSearchParams>;
}

export async function generateMetadata({ params, searchParams }: ListingVariantPageProps): Promise<Metadata> {
	const [{ category }, rawSearchParams] = await Promise.all([params, searchParams]);
	const meta = await getCategoryBySlugCached(category);
	if (!meta || meta.slug !== category) {
		// Crawlers get blocking metadata: redirect / 404 here yields a real status code.
		const current = meta?.slug ?? (await resolveCategoryRedirect(category));
		if (current) {
			permanentRedirect(`/${current}${toQueryString(rawSearchParams)}`);
		}
		notFound();
	}
	return buildCategoryMetadata(meta, rawSearchParams);
}

export default async function ListingVariantPage({ params, searchParams }: ListingVariantPageProps) {
	const [{ category }, rawSearchParams] = await Promise.all([params, searchParams]);
	const meta = await getCategoryBySlugCached(category);

	if (!meta || meta.slug !== category) {
		const current = meta?.slug ?? (await resolveCategoryRedirect(category));
		if (current) {
			permanentRedirect(`/${current}${toQueryString(rawSearchParams)}`);
		}
		notFound();
	}

	// `?page=N` past the last page is a real 404, not an empty (soft-404) listing.
	const surface = classifyListingSurface(rawSearchParams, meta.slug);
	if (meta.isActive && surface.page > 1) {
		const page = await loadCategoryProducts(parseFiltersFromSearchParams(rawSearchParams, { categorySlug: meta.slug }));
		if (surface.page > page.pageCount) {
			notFound();
		}
	}

	return (
		<>
			<CategoryIntroHero />
			{meta.isActive ? <CategoryListing meta={meta} rawSearchParams={rawSearchParams} /> : <ComingSoon meta={meta} />}
		</>
	);
}
