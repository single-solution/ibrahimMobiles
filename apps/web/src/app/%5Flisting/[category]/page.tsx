import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getCategoryBySlugCached } from "@/lib/core/cached";

import { buildCategoryMetadata, CategoryIntroHero, CategoryListing, ComingSoon, type RawSearchParams } from "@/app/[category]/_components/categoryListing";

/**
 * `/_listing/<category>` — **dynamic** variant of the category listing.
 *
 * Not linked anywhere: `next.config.ts` rewrites *document* requests for
 * `/<category>?brand=…|grade=…|min=…|max=…|stock=…|sort=…|page=…|q=…`
 * (requests without the `rsc` header) here, so crawlers and shared links
 * get server-rendered filtered HTML with exact SEO metadata (intent
 * surfaces, canonical → `/<category>`, `noindex` for filter combos). The
 * browser URL stays `/<category>?…`. Soft navigations always use the static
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
	return buildCategoryMetadata(meta, rawSearchParams);
}

export default async function ListingVariantPage({ params, searchParams }: ListingVariantPageProps) {
	const [{ category }, rawSearchParams] = await Promise.all([params, searchParams]);
	const meta = await getCategoryBySlugCached(category);

	if (!meta) {
		notFound();
	}

	return (
		<>
			<CategoryIntroHero />
			{meta.isActive ? <CategoryListing meta={meta} rawSearchParams={rawSearchParams} /> : <ComingSoon meta={meta} />}
		</>
	);
}
