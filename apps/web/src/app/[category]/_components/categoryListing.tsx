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
 *      filtered HTML with the exact SEO metadata (brand / grade / intent
 *      surfaces, pagination, canonical, noindex). `attr.*`-only URLs can't
 *      be matched by a rewrite (keys are exact) and resolve client-side on
 *      the static page.
 *
 * SEO shape (see `lib/seo/resolveListingSeo.ts`): one visible `<h1>` +
 * intro, server-rendered category content / FAQ / "shop by" links, and one
 * JSON-LD `@graph` (CollectionPage + BreadcrumbList + ItemList + FAQPage).
 */
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronRight } from "lucide-react";

import { breadcrumbNode, faqPageNode, productDisplayName, itemListNode, pageSchemaIds, productImageUrls, webPageNode, type JsonLdNode } from "@store/shared";
import { logger } from "@store/shared";

import { PageJsonLd } from "@/app/_components/seo/SiteJsonLd";
import { ShopIntroHero } from "@/app/_components/shop/ShopIntroHero";
import { ShopProductFeed } from "@/components/shared/ShopProductFeed";
import { ShopCategoryToolbar } from "@/app/_components/shop/ShopCategoryToolbar";
import { SHOP_CATEGORY_GRID_CLASS, SHOP_CATEGORY_PAGE_CLASS } from "@/lib/catalog/shopListingGrid";
import { ShopScrollReset } from "@/app/_components/shop/ShopScrollReset";
import { catalogRootHref } from "@/lib/catalog/productPaths";
import { ShopCatalogToolbarFallback, ShopIntroHeroFallback, ShopProductsAreaFallback } from "@/components/shared/ShopListingSkeleton";
import { NavigationPendingFallback } from "@/components/shared/NavigationPendingFallback";
import { StructuredContentFull } from "@/components/shared/StructuredContent";
import { parseFiltersFromSearchParams, type CategoryMeta, type ProductFilters, type ProductPage } from "@/lib/core";
import { getBrandsCached, getGradesCached, getProductsPageCached } from "@/lib/core/cached";
import { listingFilterParams } from "@/lib/core/listingFilterKey";
import { buildPageMetadata } from "@/lib/seo/pageMetadata";
import { resolveListingSeo, type ResolvedListingSeo } from "@/lib/seo/resolveListingSeo";
import { getSeoSettings } from "@/lib/seo/seoSettings";
import { getIndexableListingSurfaces } from "@/lib/seo/sitemapData";

/**
 * Shared shop intro banner. Lives in the listing pages (not the category
 * layout) so the PDP never renders + discards it (audit #32). Its headline
 * renders as a `<p>` — the listing owns the page `<h1>`.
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
		return { title: "Shop", robots: { index: false, follow: true } };
	}
	const [listing, settings] = await Promise.all([resolveListingSeo(meta, rawSearchParams), getSeoSettings()]);
	return buildPageMetadata({
		title: listing.title,
		description: listing.description,
		canonical: listing.canonical,
		robots: listing.robots,
		settings,
	});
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
	const listing = await resolveListingSeo(meta, rawSearchParams);

	// The params this render was produced for — the client compares them to
	// the live URL and only fetches when they differ.
	const initialQuery = listingFilterParams(rawSearchParams).toString();
	const isFirstPage = listing.surface.page <= 1;

	return (
		<>
			<Suspense fallback={null}>
				<ShopScrollReset />
			</Suspense>
			<Suspense fallback={null}>
				<ListingJsonLd meta={meta} filters={filters} listing={listing} />
			</Suspense>

			<div className={`${SHOP_CATEGORY_PAGE_CLASS} pt-8 sm:pt-10 md:pt-14 pb-10 md:pb-20`}>
				<div className="reveal reveal-rise">
					<Suspense fallback={<ShopCatalogToolbarFallback />}>
						<ShopCategoryToolbar activeSlug={meta.slug} filters={filters} initialQuery={initialQuery} />
					</Suspense>
				</div>

				<ListingHeader listing={listing} showIntro={isFirstPage} />

				<div className="shop-listing-mobile-scroll-pad pt-1">
					<Suspense fallback={<ShopProductsAreaFallback />}>
						<NavigationPendingFallback fallback={<ShopProductsAreaFallback />}>
							<ProductsArea meta={meta} filters={filters} listing={listing} initialQuery={initialQuery} />
						</NavigationPendingFallback>
					</Suspense>
				</div>

				{isFirstPage ? (
					<Suspense fallback={null}>
						<ListingSeoContent meta={meta} listing={listing} />
					</Suspense>
				) : null}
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
export async function loadCategoryProducts(filters: ProductFilters): Promise<ProductPage> {
	try {
		return await getProductsPageCached(filters);
	} catch (error) {
		logger.error({ error }, "shop: category products load failed, serving empty page this render");
		return { products: [], total: 0, page: 1, pageSize: 0, pageCount: 1 };
	}
}

/* ───────────────────────────── Visible header ───────────────────────────── */

function ListingHeader({ listing, showIntro }: { listing: ResolvedListingSeo; showIntro: boolean }) {
	// Mirrors the BreadcrumbList JSON-LD (Home › Category › …).
	const trail = [{ name: "Home", path: "/" }, ...listing.crumbs];
	return (
		<header className="mt-5 md:mt-8">
			<nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1 text-xs text-[var(--color-ink-500)] sm:text-sm">
				{trail.map((crumb, index) => (
					<span key={crumb.path} className="inline-flex items-center gap-1">
						{index > 0 ? <ChevronRight size={14} aria-hidden className="shrink-0" /> : null}
						{index < trail.length - 1 ? (
							<Link href={crumb.path} className="hover:text-[var(--color-ink-800)]">
								{crumb.name}
							</Link>
						) : (
							<span aria-current="page" className="text-[var(--color-ink-800)]">
								{crumb.name}
							</span>
						)}
					</span>
				))}
			</nav>
			<h1 className="font-headline text-2xl font-semibold tracking-tight text-[var(--color-ink-900)] md:text-3xl">
				{listing.headline}
				{listing.surface.page > 1 ? <span className="text-[var(--color-ink-500)]"> — Page {listing.surface.page}</span> : null}
			</h1>
			{showIntro && listing.intro ? <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-[var(--color-ink-600)] md:text-[15px]">{listing.intro}</p> : null}
		</header>
	);
}

/* ──────────────────────── Content, FAQ, internal links ──────────────────────── */

interface ShopByLink {
	href: string;
	label: string;
}

async function loadShopByLinks(meta: CategoryMeta, listing: ResolvedListingSeo): Promise<{ title: string; links: ShopByLink[] }[]> {
	const [surfaces, brands, grades] = await Promise.all([getIndexableListingSurfaces(), getBrandsCached(meta.slug).catch(() => []), getGradesCached().catch(() => [])]);
	const brandName = new Map(brands.map((brand) => [brand.slug, brand.name]));
	const gradeLabel = new Map(grades.filter((grade) => grade.categorySlug === meta.slug).map((grade) => [grade.slug, grade.label]));
	const inCategory = surfaces.filter((surface) => surface.categorySlug === meta.slug);
	const groups: { title: string; links: ShopByLink[] }[] = [];

	if (listing.kind === "category" || listing.kind === "grade") {
		const brandLinks = inCategory
			.filter((surface) => surface.kind === "brand" && brandName.has(surface.brandSlug!))
			.map((surface) => ({ href: `/${meta.slug}?brand=${encodeURIComponent(surface.brandSlug!)}`, label: `${brandName.get(surface.brandSlug!)} ${meta.label}` }));
		if (brandLinks.length > 0) groups.push({ title: `Shop ${meta.label.toLowerCase()} by brand`, links: brandLinks });
	}
	if (listing.kind === "category" || listing.kind === "brand") {
		const gradeLinks = inCategory
			.filter((surface) => surface.kind === "grade" && gradeLabel.has(surface.gradeSlug!))
			.map((surface) => ({ href: `/${meta.slug}?grade=${encodeURIComponent(surface.gradeSlug!)}`, label: `${gradeLabel.get(surface.gradeSlug!)} ${meta.label}` }));
		if (gradeLinks.length > 0) groups.push({ title: `Shop ${meta.label.toLowerCase()} by condition`, links: gradeLinks });
	}
	const brandFilter = listing.kind === "brand" || listing.kind === "brandGrade" ? listing.surface.brandSlug : undefined;
	const comboLinks = inCategory
		.filter((surface) => surface.kind === "brandGrade" && brandName.has(surface.brandSlug!) && gradeLabel.has(surface.gradeSlug!))
		.filter((surface) => !brandFilter || surface.brandSlug === brandFilter)
		.filter((surface) => !(listing.kind === "brandGrade" && surface.gradeSlug === listing.surface.gradeSlug))
		.slice(0, 24)
		.map((surface) => ({
			href: `/${meta.slug}?brand=${encodeURIComponent(surface.brandSlug!)}&grade=${encodeURIComponent(surface.gradeSlug!)}`,
			label: `${brandName.get(surface.brandSlug!)} ${meta.label} — ${gradeLabel.get(surface.gradeSlug!)}`,
		}));
	if (comboLinks.length > 0)
		groups.push({ title: brandFilter ? `More ${brandName.get(brandFilter) ?? ""} ${meta.label.toLowerCase()} by condition` : "Popular searches", links: comboLinks });
	return groups;
}

async function ListingSeoContent({ meta, listing }: { meta: CategoryMeta; listing: ResolvedListingSeo }) {
	const groups = await loadShopByLinks(meta, listing).catch(() => []);
	const faqs = listing.kind === "category" ? (meta.seo?.faqs ?? []).filter((faq) => faq.question.trim() && faq.answer.trim()) : [];
	// The summary already renders as the intro under the H1 — only the bullets repeat here.
	const bullets = meta.content?.bullets ?? [];
	const showContent = listing.kind === "category" && bullets.length > 0;
	if (!showContent && faqs.length === 0 && groups.length === 0) {
		return null;
	}
	return (
		<section aria-label={`About ${meta.label}`} className="mt-12 space-y-8 border-t border-[var(--color-ink-100)] pt-8 md:mt-16 md:pt-10">
			{showContent ? (
				<div>
					<h2 className="text-lg font-semibold tracking-tight text-[var(--color-ink-900)] md:text-xl">About our {meta.label.toLowerCase()}</h2>
					<StructuredContentFull
						content={meta.content ? { ...meta.content, summary: "" } : undefined}
						fallback=""
						iconColor="var(--color-accent-700)"
						iconSize={14}
						iconSizeClass="size-[14px]"
						className="mt-3 max-w-3xl text-[14px] leading-relaxed text-[var(--color-ink-600)] md:text-[15px]"
						bulletItemClassName="text-[13.5px] text-[var(--color-ink-700)]"
					/>
				</div>
			) : null}

			{faqs.length > 0 ? (
				<div>
					<h2 className="text-lg font-semibold tracking-tight text-[var(--color-ink-900)] md:text-xl">{meta.label} FAQs</h2>
					<div className="mt-3 max-w-3xl divide-y divide-[var(--color-ink-100)] rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)]">
						{faqs.map((faq) => (
							<details key={faq.question} className="group px-4 py-3">
								<summary className="cursor-pointer list-none text-[14px] font-semibold text-[var(--color-ink-900)] marker:hidden">
									<h3 className="inline">{faq.question}</h3>
								</summary>
								<p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink-600)]">{faq.answer}</p>
							</details>
						))}
					</div>
				</div>
			) : null}

			{groups.map((group) => (
				<nav key={group.title} aria-label={group.title}>
					<h2 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-600)]">{group.title}</h2>
					<ul className="mt-3 flex flex-wrap gap-2">
						{group.links.map((link) => (
							<li key={link.href}>
								<Link
									href={link.href}
									prefetch={false}
									className="inline-flex rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--color-ink-800)] hover:border-[var(--color-ink-400)]"
								>
									{link.label}
								</Link>
							</li>
						))}
					</ul>
				</nav>
			))}
		</section>
	);
}

/* ──────────────────────────── JSON-LD slot ──────────────────────────── */

async function ListingJsonLd({ meta, filters, listing }: { meta: CategoryMeta; filters: ProductFilters; listing: ResolvedListingSeo }) {
	if (!listing.indexable) {
		// Filtered / thin pages are noindex — no rich-result markup for them.
		return null;
	}
	const [page, settings] = await Promise.all([loadCategoryProducts(filters), getSeoSettings()]);
	const url = listing.canonical;
	const ids = pageSchemaIds(url);
	const faqs = listing.kind === "category" && listing.surface.page <= 1 ? (meta.seo?.faqs ?? []) : [];
	const faqNode = faqPageNode(url, faqs);
	const items = page.products.map((product) => ({
		url: `${settings.siteUrl}/${product.categorySlug}/${product.slug}`,
		name: productDisplayName(product.brandName, product.name),
		image: productImageUrls(product)[0],
	}));
	const nodes: Array<JsonLdNode | null> = [
		webPageNode({
			siteUrl: settings.siteUrl,
			url,
			name: listing.surface.page > 1 ? `${listing.headline} — Page ${listing.surface.page}` : listing.headline,
			description: listing.description,
			type: "CollectionPage",
			hasBreadcrumb: true,
			mainEntityId: items.length > 0 ? ids.itemList : undefined,
		}),
		breadcrumbNode(url, [{ name: "Home", url: `${settings.siteUrl}/` }, ...listing.crumbs.map((crumb) => ({ name: crumb.name, url: `${settings.siteUrl}${crumb.path}` }))]),
		itemListNode(url, items, listing.headline),
		faqNode,
	];
	return <PageJsonLd nodes={nodes} />;
}

/* ─────────────────────── Async RSC section loaders ─────────────────────── */

interface ProductsAreaProps {
	meta: CategoryMeta;
	filters: ProductFilters;
	listing: ResolvedListingSeo;
	initialQuery: string;
}

async function ProductsArea({ meta, filters, listing, initialQuery }: ProductsAreaProps) {
	const page = await loadCategoryProducts(filters);
	const apiParams: Record<string, string> = { category: meta.slug };
	if (listing.kind === "brand" || listing.kind === "brandGrade") {
		apiParams.brand = listing.surface.brandSlug!;
	}
	if (listing.kind === "grade" || listing.kind === "brandGrade") {
		apiParams.grade = listing.surface.gradeSlug!;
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
