/**
 * Shared implementation of the category listing (`/<category>`).
 *
 * Rendered by two routes:
 *
 *   1. `app/[category]/page.tsx` — **static / ISR**. Never reads
 *      `searchParams`; always renders the unfiltered first page. Every soft
 *      navigation (filter toggles are RSC requests) lands here, and the
 *      client resolves the filtered listing via `/api/products` +
 *      `/api/facets` (CDN-cached) — see `useInfiniteProducts`.
 *   2. `app/%5Flisting/[category]/page.tsx` — **dynamic**. `next.config.ts`
 *      rewrites *document* requests (no `rsc` header) that carry a filter
 *      param (`brand`, `grade`, `min`, `max`, `stock`, `sort`, `page`, `q`)
 *      there, so crawlers and shared links still get server-rendered
 *      filtered HTML with the exact SEO metadata (intent surfaces,
 *      canonical, noindex). `attr.*`-only URLs can't be matched by a
 *      rewrite (keys are exact) and resolve client-side on the static page.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { logger } from "@store/shared";

import { ShopIntroHero } from "@/app/_components/shop/ShopIntroHero";
import { ShopProductFeed } from "@/components/shared/ShopProductFeed";
import { ShopCategoryToolbar } from "@/app/_components/shop/ShopCategoryToolbar";
import { SHOP_CATEGORY_GRID_CLASS, SHOP_CATEGORY_PAGE_CLASS } from "@/lib/catalog/shopListingGrid";
import { ShopScrollReset } from "@/app/_components/shop/ShopScrollReset";
import { catalogRootHref, categoryHref } from "@/lib/catalog/productPaths";
import { ShopCatalogToolbarFallback, ShopIntroHeroFallback, ShopProductsAreaFallback } from "@/components/shared/ShopListingSkeleton";
import { NavigationPendingFallback } from "@/components/shared/NavigationPendingFallback";
import { StructuredContentFull } from "@/components/shared/StructuredContent";
import { parseFiltersFromSearchParams, type CategoryMeta, type ProductFilters, type ProductPage } from "@/lib/core";
import { getProductsPageCached } from "@/lib/core/cached";
import { listingFilterParams } from "@/lib/core/listingFilterKey";
import { composeCategorySeo, composeIntentSurfaceSeo } from "@/lib/seo/composeSeoMeta";
import { shouldNoindexFilteredCategoryPageAsync } from "@/lib/seo/filteredListingRobots";
import { resolveIntentSurfacePage } from "@/lib/seo/resolveIntentSurfacePage";
import { getSeoSettings } from "@/lib/seo/seoSettings";
import { breadcrumbJsonLd, collectionPageJsonLd, jsonLdScriptContent } from "@/lib/seo/jsonLd";

/**
 * Shared shop intro banner. Lives in the listing pages (not the category
 * layout) so the PDP never renders + discards it (audit #32).
 */
export function CategoryIntroHero() {
	return (
		<Suspense fallback={<ShopIntroHeroFallback />}>
			<ShopIntroHero />
		</Suspense>
	);
}

export type RawSearchParams = Record<string, string | string[] | undefined>;

/** Static variant passes `{}` — the unfiltered listing. */
export const NO_SEARCH_PARAMS: RawSearchParams = Object.freeze({}) as RawSearchParams;

export async function buildCategoryMetadata(meta: CategoryMeta | null, rawSearchParams: RawSearchParams): Promise<Metadata> {
	if (!meta) {
		return { title: "Shop" };
	}
	const seoSettings = await getSeoSettings();
	const filters = parseFiltersFromSearchParams(rawSearchParams, { categorySlug: meta.slug });
	const intentSurface = await resolveIntentSurfacePage({
		category: meta,
		filters,
		rawSearchParams,
		seoSettings,
	});

	if (intentSurface?.showHeader) {
		const resolved = composeIntentSurfaceSeo({
			surface: {
				key: intentSurface.key,
				title: intentSurface.title,
				description: intentSurface.description,
				canonicalQuery: intentSurface.canonicalQuery,
			},
			settings: seoSettings,
			isIndexable: intentSurface.isIndexable,
		});
		return {
			title: resolved.title,
			description: resolved.description,
			alternates: { canonical: resolved.canonical },
			robots: resolved.robots,
			openGraph: {
				title: resolved.title,
				description: resolved.description,
				url: resolved.canonical,
				type: "website",
			},
			twitter: {
				card: resolved.twitterCard,
				title: resolved.title,
				description: resolved.description,
			},
		};
	}

	const resolved = composeCategorySeo({
		category: {
			slug: meta.slug,
			label: meta.label,
			description: meta.description,
		},
		settings: seoSettings,
	});
	const noindexFiltered = await shouldNoindexFilteredCategoryPageAsync(rawSearchParams, meta.slug, filters);
	const robots = noindexFiltered ? "noindex,follow" : resolved.robots;

	return {
		title: resolved.title,
		description: resolved.description,
		alternates: { canonical: resolved.canonical },
		robots,
		openGraph: {
			title: resolved.title,
			description: resolved.description,
			url: resolved.canonical,
			type: "website",
			images: resolved.ogImageUrl ? [resolved.ogImageUrl] : undefined,
		},
		twitter: {
			card: resolved.twitterCard,
			title: resolved.title,
			description: resolved.description,
			images: resolved.ogImageUrl ? [resolved.ogImageUrl] : undefined,
		},
	};
}

interface CategoryListingProps {
	meta: CategoryMeta;
	rawSearchParams: RawSearchParams;
}

/** Listing body for an *active* category (callers handle 404 / coming-soon). */
export async function CategoryListing({ meta, rawSearchParams }: CategoryListingProps) {
	const filters = parseFiltersFromSearchParams(rawSearchParams, {
		categorySlug: meta.slug,
	});

	const seoSettings = await getSeoSettings();
	const intentSurface = await resolveIntentSurfacePage({
		category: meta,
		filters,
		rawSearchParams,
		seoSettings,
	});

	// The params this render was produced for — the client compares them to
	// the live URL and only fetches when they differ.
	const initialQuery = listingFilterParams(rawSearchParams).toString();

	return (
		<>
			<Suspense fallback={null}>
				<ShopScrollReset />
			</Suspense>
			<Suspense fallback={null}>
				<CategoryJsonLd meta={meta} filters={filters} intentSurface={intentSurface} />
			</Suspense>

			<div className={`${SHOP_CATEGORY_PAGE_CLASS} pt-8 sm:pt-10 md:pt-14 pb-10 md:pb-20`}>
				<div className="reveal reveal-rise">
					<Suspense fallback={<ShopCatalogToolbarFallback />}>
						<ShopCategoryToolbar activeSlug={meta.slug} filters={filters} initialQuery={initialQuery} />
					</Suspense>
				</div>

				<div className="shop-listing-mobile-scroll-pad pt-1">
					<Suspense fallback={<ShopProductsAreaFallback />}>
						<NavigationPendingFallback fallback={<ShopProductsAreaFallback />}>
							<ProductsArea meta={meta} filters={filters} intentSurface={intentSurface} initialQuery={initialQuery} />
						</NavigationPendingFallback>
					</Suspense>
				</div>
			</div>
		</>
	);
}

/* ─────────────────────────── Resilient reads ─────────────────────────── */

/**
 * Mirrors the `/deals` resilience pattern: a failed listing read degrades to
 * an empty page (and logs the real cause server-side) rather than 500-ing the
 * whole category route.
 */
async function loadCategoryProducts(filters: ProductFilters): Promise<ProductPage> {
	try {
		return await getProductsPageCached(filters);
	} catch (error) {
		logger.error({ error }, "shop: category products load failed, serving empty page this render");
		return { products: [], total: 0, page: 1, pageSize: 0, pageCount: 1 };
	}
}

/* ──────────────────────────── JSON-LD slot ──────────────────────────── */

interface CategoryJsonLdProps {
	meta: CategoryMeta;
	filters: ProductFilters;
	intentSurface: Awaited<ReturnType<typeof resolveIntentSurfacePage>>;
}

async function CategoryJsonLd({ meta, filters, intentSurface }: CategoryJsonLdProps) {
	const [page, seoSettings] = await Promise.all([loadCategoryProducts(filters), getSeoSettings()]);
	const pageUrl = intentSurface?.showHeader ? `${seoSettings.siteUrl}/${meta.slug}${intentSurface.canonicalQuery}` : undefined;
	const pageName = intentSurface?.showHeader ? intentSurface.headline : undefined;
	const collectionLd = collectionPageJsonLd({
		category: { slug: meta.slug, label: meta.label },
		products: page.products,
		settings: seoSettings,
		pageUrl,
		pageName,
	});
	const breadcrumbItems = [
		{ name: "Home", url: seoSettings.siteUrl },
		{ name: meta.label, url: `${seoSettings.siteUrl}${categoryHref(meta.slug)}` },
	];
	if (intentSurface?.showHeader) {
		breadcrumbItems.push({
			name: intentSurface.headline,
			url: `${seoSettings.siteUrl}/${meta.slug}${intentSurface.canonicalQuery}`,
		});
	}
	const breadcrumbLd = breadcrumbJsonLd(breadcrumbItems);
	return (
		<>
			<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScriptContent(collectionLd) }} />
			<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScriptContent(breadcrumbLd) }} />
		</>
	);
}

/* ─────────────────────── Async RSC section loaders ─────────────────────── */

interface ProductsAreaProps {
	meta: CategoryMeta;
	filters: ProductFilters;
	intentSurface: Awaited<ReturnType<typeof resolveIntentSurfacePage>>;
	initialQuery: string;
}

async function ProductsArea({ meta, filters, intentSurface, initialQuery }: ProductsAreaProps) {
	const page = await loadCategoryProducts(filters);
	const apiParams: Record<string, string> = { category: meta.slug };
	if (intentSurface?.showHeader) {
		apiParams.brand = intentSurface.key.brandSlug;
		apiParams.grade = intentSurface.key.gradeSlug;
	}
	return <ShopProductFeed initialPage={page} categoryLabel={meta.label} apiParams={apiParams} gridClassName={SHOP_CATEGORY_GRID_CLASS} initialQuery={initialQuery} />;
}

/* ─────────────────────── Static, data-free pieces ─────────────────────── */

export function ComingSoon({ meta }: { meta: CategoryMeta }) {
	return (
		<div className="mx-auto max-w-2xl px-6 pb-24 pt-16 text-center md:pt-24">
			<p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--color-accent-700)]">Coming soon</p>
			<h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--color-ink-900)] md:text-4xl">{meta.label}</h1>
			<StructuredContentFull
				content={meta.content}
				fallback={meta.description}
				iconColor="var(--color-accent-700)"
				iconSize={14}
				iconSizeClass="size-[14px]"
				className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-[var(--color-ink-600)]"
				bulletItemClassName="justify-center text-[13.5px] text-[var(--color-ink-700)]"
			/>
			<Link
				href={catalogRootHref()}
				className="mt-6 inline-flex items-center gap-1 rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-4 py-2 text-[13px] font-semibold text-[var(--color-ink-800)] hover:border-[var(--color-ink-300)]"
			>
				Browse other shops →
			</Link>
		</div>
	);
}
