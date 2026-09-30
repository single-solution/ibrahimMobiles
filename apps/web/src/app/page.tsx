import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

import { logger } from "@store/shared";

import { CatalogSearchResults } from "@/app/_components/shop/CatalogSearchResults";
import { categoryHref } from "@/lib/catalog/productPaths";
import { getCategoriesCached, getStoreSettingsCached } from "@/lib/core/cached";

/**
 * `/` — **static (ISR)**: redirects (307) to the first active category.
 *
 *   • `?q=<term>` / `?query=<term>` never reach this file — `next.config.ts`
 *     rewrites them to the dynamic `app/%5Fsearch` route (URL unchanged).
 *   • The redirect target is DB-driven (category sort order), so it can't be
 *     a `next.config` redirect; instead this page never reads
 *     `searchParams`, is prerendered, and the cached 307 is served from the
 *     CDN. It re-renders when the `catalog` tag is busted (admin reorders /
 *     toggles a category) or after `revalidate`.
 *   • No active category (empty store) → browse-all fallback listing.
 */
export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
	const { siteName } = await getStoreSettingsCached();
	return {
		title: "Shop",
		description: `Browse ${siteName} by category. Every item graded by condition.`,
	};
}

export default async function CatalogIndexPage() {
	let categories: Awaited<ReturnType<typeof getCategoriesCached>> = [];
	try {
		categories = await getCategoriesCached();
	} catch (error) {
		// At runtime, throw so ISR keeps serving the last good redirect instead
		// of caching a fallback for an hour. At build (no Mongo), degrade.
		if (process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD) {
			throw error;
		}
		logger.error({ error }, "catalog: categories load failed at build, rendering browse-all fallback");
		return <CatalogSearchResults query="" requestedPage={1} />;
	}

	const firstActive = categories.find((category) => category.isActive);

	if (!firstActive) {
		return <CatalogSearchResults query="" requestedPage={1} />;
	}

	redirect(categoryHref(firstActive.slug));
}
