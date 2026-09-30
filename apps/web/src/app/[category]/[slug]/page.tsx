import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ChevronRight } from "lucide-react";

import type { Product } from "@store/shared";
import { buildProductSeoFacts, productConfiguratorAttributeSlugs, type GradeDescriptor } from "@store/shared";

import { PdpScrollReset } from "./_components/PdpScrollReset";
import { ProductChatBeacon } from "./_components/ProductChatBeacon";
import { GradeShowcase } from "@/components/shared/GradeShowcase";
import { VariantAwareGallery } from "@/components/shared/PdpGallery";
import { PdpOfferBadgeOverlay } from "@/components/shared/PdpOfferBadgeOverlay";
import { ProductCard } from "@/components/shared/ProductCard";
import { ProductCardSkeleton } from "@/components/shared/ProductCardSkeleton";
import { Skeleton } from "@/components/ui/Skeleton";
import { VariantProvider } from "@/components/shared/VariantContext";
import { VariantSelector } from "@/components/shared/VariantSelector";
import { hasPdpConfigurationInSearch, resolveExactVariantFromSearch } from "@/lib/catalog/pdpSelection";
import { getDefaultVariant } from "@/lib/productSummary";
import { productAbsoluteUrl, productHref, categoryHref } from "@/lib/catalog/productPaths";
import {
	getAttributesCached,
	getBrandBySlugCached,
	getCategoryBySlugCached,
	getGradesCached,
	getProductBySlugCached,
	getProductsPageCached,
	getStoreSettingsCached,
} from "@/lib/core/cached";
import { getProductLiveCommerce, mergeProductWithLiveCommerce } from "@/lib/core/liveCommerce";
import { composeProductPageSeo } from "@/lib/seo/composeSeoMeta";
import { getSeoSettings } from "@/lib/seo/seoSettings";
import { breadcrumbJsonLd, buildProductFaqJsonLd, faqPageJsonLd, jsonLdScriptContent, productJsonLd } from "@/lib/seo/jsonLd";
import { STOREFRONT_SHELL_CLASS } from "@/lib/layout/storefrontShell";

/**
 * Category-agnostic product detail page at `/shop/<categorySlug>/<productSlug>`.
 */

/**
 * Partial dynamism: the static shell (gallery, breadcrumbs, name,
 * description, grade copy, related rail, JSON-LD) is ISR-cached with
 * admin-tag busting; live per-variant pricing + stock streams in through
 * the `<LiveVariantSelector>` Suspense boundary via
 * `getProductLiveCommerce`, so the shell never blocks on the
 * freshness-critical commerce query.
 *
 * Result: `<Link>` prefetch can warm the page chrome, the click renders
 * the shell instantly, and the variant card streams in within the same
 * paint cycle.
 */
export const revalidate = 60;

interface ProductDetailPageProps {
	params: Promise<{ category: string; slug: string }>;
	searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

/** Pool size we fetch when looking for "related" items — over-fetched so we
 *  can drop the current product before slicing to the display cap. */
const RELATED_PRODUCTS_POOL = 8;
/** Final number of related items rendered next to the product detail view. */
const RELATED_PRODUCTS_DISPLAY_COUNT = 4;

function attributeSlugsForProduct(product: Product, allAttributes: Awaited<ReturnType<typeof getAttributesCached>>): string[] {
	const categoryAttributes = allAttributes.filter((row) => row.categorySlug === product.categorySlug);
	return productConfiguratorAttributeSlugs(product, categoryAttributes);
}

function gradeLabelsForCategory(grades: GradeDescriptor[], categorySlug: string): Record<string, string> {
	const labels: Record<string, string> = {};
	for (const grade of grades) {
		if (grade.categorySlug === categorySlug) {
			labels[grade.slug] = grade.label;
		}
	}
	return labels;
}

function seoFactsContext(product: Product, allAttributes: Awaited<ReturnType<typeof getAttributesCached>>, gradeLabels: Record<string, string>) {
	const categoryAttributes = allAttributes.filter((row) => row.categorySlug === product.categorySlug);
	return {
		gradeLabels,
		attributes: categoryAttributes,
	};
}

export async function generateMetadata({ params, searchParams }: ProductDetailPageProps): Promise<Metadata> {
	const [{ category, slug }, search] = await Promise.all([params, searchParams]);
	const product = await getProductBySlugCached(slug);
	if (!product) {
		return { title: "Not found" };
	}
	const [brand, categoryMeta, seoSettings, allAttributes, allGrades] = await Promise.all([
		getBrandBySlugCached(product.brandSlug, product.categorySlug),
		getCategoryBySlugCached(category),
		getSeoSettings(),
		getAttributesCached(),
		getGradesCached(),
	]);
	const gradeLabels = gradeLabelsForCategory(allGrades, product.categorySlug);
	const factsContext = seoFactsContext(product, allAttributes, gradeLabels);
	const attributeSlugs = attributeSlugsForProduct(product, allAttributes);
	const hasVariantQueryParams = hasPdpConfigurationInSearch(search, attributeSlugs);
	const selectedVariant = hasVariantQueryParams ? resolveExactVariantFromSearch(product, search, attributeSlugs) : null;
	const heroImage = product.images?.[0];
	const resolved = composeProductPageSeo({
		product,
		brand: brand ? { slug: brand.slug, name: brand.name } : null,
		category: categoryMeta ? { slug: categoryMeta.slug, label: categoryMeta.label } : null,
		settings: seoSettings,
		seo: product.seo,
		factsContext,
		selectedVariant,
		hasVariantQueryParams,
	});
	const canonical = resolved.canonical;
	const brandName = brand?.name ?? product.brandName;
	return {
		title: resolved.title,
		description: resolved.description,
		alternates: { canonical },
		robots: resolved.robots,
		openGraph: {
			title: resolved.title,
			description: resolved.description,
			url: canonical,
			type: "website",
			images: heroImage
				? [
						{
							url: resolved.ogImageUrl || heroImage.variants.detail,
							width: heroImage.width,
							height: heroImage.height,
							alt: heroImage.alt || `${brandName} ${product.name}`,
						},
					]
				: undefined,
		},
		twitter: {
			card: resolved.twitterCard,
			title: resolved.title,
			description: resolved.description,
			images: resolved.ogImageUrl ? [resolved.ogImageUrl] : undefined,
		},
	};
}

export default async function ProductDetailPage({ params, searchParams }: ProductDetailPageProps) {
	const [{ category, slug }, search] = await Promise.all([params, searchParams]);

	// Live per-variant commerce (`getProductLiveCommerce`) is deliberately NOT
	// awaited here — it is uncached, so awaiting it at the top level would
	// block TTFB for the whole page. It streams in inside
	// `<LiveVariantSelector>` behind a Suspense boundary instead; everything
	// else on the page renders from the ISR-cached product shell. Kick the
	// query off now (React `cache()` dedupes) so it overlaps the shell reads.
	getProductLiveCommerce(slug).catch(() => undefined);
	const [categoryMeta, product, allAttributes, allGrades, seoSettings, storeSettings] = await Promise.all([
		getCategoryBySlugCached(category),
		getProductBySlugCached(slug),
		getAttributesCached(),
		getGradesCached(),
		getSeoSettings(),
		getStoreSettingsCached(),
	]);

	if (!categoryMeta) {
		notFound();
	}

	if (!product) {
		notFound();
	}

	const storefrontProduct = product;

	const attributeSlugs = attributeSlugsForProduct(storefrontProduct, allAttributes);
	const exactFromUrl = resolveExactVariantFromSearch(storefrontProduct, search, attributeSlugs);
	const variantForSeo = exactFromUrl ?? getDefaultVariant(storefrontProduct);

	if (storefrontProduct.categorySlug !== categoryMeta.slug) {
		redirect(productHref(storefrontProduct));
	}

	const brand = await getBrandBySlugCached(storefrontProduct.brandSlug, storefrontProduct.categorySlug);
	const brandName = brand?.name ?? storefrontProduct.brandSlug;
	const brandFilterHref = `${categoryHref(categoryMeta.slug)}?brand=${storefrontProduct.brandSlug}`;
	const gradeLabels = gradeLabelsForCategory(allGrades, storefrontProduct.categorySlug);
	const factsContext = seoFactsContext(storefrontProduct, allAttributes, gradeLabels);
	const categoryGrades = allGrades.filter((grade) => grade.categorySlug === storefrontProduct.categorySlug);
	const productFacts = buildProductSeoFacts(storefrontProduct, seoSettings.seoStoreName.trim() || seoSettings.siteName, factsContext, categoryMeta.label);

	const productLd = productJsonLd({
		product: storefrontProduct,
		brand: brand ? { slug: brand.slug, name: brand.name } : null,
		category: { slug: categoryMeta.slug, label: categoryMeta.label },
		settings: seoSettings,
		gradeLabels,
		attributes: factsContext.attributes,
		facts: productFacts,
		merchant: {
			courierFlatFeeRupees: storeSettings.courierFlatFeeRupees,
			freeDeliveryThresholdRupees: storeSettings.freeDeliveryThresholdRupees,
			moneybackDays: storeSettings.moneybackDays,
			deliveryNote: storeSettings.globalDeliveryNote,
		},
	});
	const faqLd =
		storefrontProduct.seo?.faqs && storefrontProduct.seo.faqs.length > 0
			? faqPageJsonLd(storefrontProduct.seo.faqs)
			: buildProductFaqJsonLd(storefrontProduct, seoSettings, {
					categoryLabel: categoryMeta.label,
					gradeLabels,
					attributes: factsContext.attributes,
					grades: categoryGrades,
				});
	const breadcrumbLd = breadcrumbJsonLd([
		{ name: "Home", url: seoSettings.siteUrl },
		{
			name: categoryMeta.label,
			url: `${seoSettings.siteUrl}${categoryHref(categoryMeta.slug)}`,
		},
		{
			name: brandName,
			url: `${seoSettings.siteUrl}${brandFilterHref}`,
		},
		{
			name: `${brandName} ${storefrontProduct.name}`,
			url: productAbsoluteUrl(seoSettings.siteUrl, storefrontProduct, {
				variant: variantForSeo,
			}),
		},
	]);

	return (
		<VariantProvider product={storefrontProduct}>
			<PdpScrollReset />
			<ProductChatBeacon productId={storefrontProduct.id} productName={`${brandName} ${storefrontProduct.name}`} />
			<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScriptContent(productLd) }} />
			{faqLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScriptContent(faqLd) }} /> : null}
			<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScriptContent(breadcrumbLd) }} />
			{/* One responsive tree: mobile stacks gallery → selector → grade →
			    related; from `md` the gallery and selector sit side by side.
			    Above-the-fold blocks (breadcrumbs, gallery, selector) never use
			    `.reveal` so the LCP image paints straight from SSR HTML. */}
			<div className={`pdp-shell pb-[calc(80px+env(safe-area-inset-bottom,0px))] pt-2 md:pb-12 md:pt-8 ${STOREFRONT_SHELL_CLASS}`}>
				<Breadcrumbs
					categorySlug={categoryMeta.slug}
					categoryLabel={categoryMeta.label}
					brandName={brandName}
					brandFilterHref={brandFilterHref}
					modelName={storefrontProduct.name}
				/>

				<div className="mt-3 md:mt-6 md:grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:items-start md:gap-10">
					<div className="relative min-w-0 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)] md:rounded-[var(--radius-xl)] md:p-2">
						<VariantAwareGallery product={storefrontProduct} brandName={brandName} layout="responsive" />
						<PdpOfferBadgeOverlay product={storefrontProduct} />
					</div>

					<div className="mt-4 min-w-0 md:mt-0 md:flex md:min-h-0 md:flex-col md:space-y-5">
						<Suspense fallback={<VariantSelectorSkeleton product={storefrontProduct} brandName={brandName} />}>
							<LiveVariantSelector product={storefrontProduct} slug={slug} brandName={brandName} />
						</Suspense>
					</div>
				</div>

				<div className="reveal mt-5 md:mt-0">
					<GradeShowcase product={storefrontProduct} variant="responsive" />
				</div>

				<section className="reveal pdp-related-panel cv-auto mt-5 md:mt-16">
					<div className="mb-3 flex items-center justify-between gap-3 px-1 md:mb-0 md:items-end md:px-0">
						<h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-accent-800)] md:text-3xl md:normal-case md:tracking-tight md:text-[var(--color-ink-900)]">
							More from {brandName}
						</h2>
						<Link href={brandFilterHref} prefetch={false} className="text-[13px] text-[var(--color-accent-700)] hover:underline md:text-sm md:font-medium">
							See all<span className="hidden md:inline"> {brandName} →</span>
						</Link>
					</div>
					<Suspense fallback={<RelatedRailSkeleton />}>
						<RelatedRail product={storefrontProduct} brandName={brandName} />
					</Suspense>
				</section>
			</div>
		</VariantProvider>
	);
}

/* ─────────────────────── Variant selector skeleton ─────────────────────── */

interface VariantSelectorSkeletonProps {
	product: Product;
	brandName: string;
}

/**
 * Shape-matched skeleton for the `<VariantSelector>` Suspense slot. We
 * already know the product name, brand, and which variants exist (from
 * the cached shell), so we paint everything except the parts that
 * depend on live commerce — price, stock count, "in stock" pill, and
 * the CTA. Those are the only blocks that shimmer. The heading matches
 * `VariantSelector`'s own `<h1>` so the swap does not shift layout.
 */
function VariantSelectorSkeleton({ product, brandName }: VariantSelectorSkeletonProps) {
	const variantCount = Math.max(1, Math.min(product.variants.length, 6));
	return (
		<div className="space-y-3 md:space-y-5">
			<header className="rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-3 py-2.5 shadow-[var(--shadow-sm)] md:px-4 md:py-3">
				<h1 className="text-lg font-semibold leading-tight tracking-tight text-[var(--color-ink-900)] sm:text-xl md:text-4xl md:leading-[1.08] md:tracking-[-0.02em]">{`${brandName} ${product.name}`}</h1>
			</header>
			<div className="space-y-1.5">
				<Skeleton shape="text" className="h-8 w-36 md:h-9 md:w-44" />
				<Skeleton shape="text" className="h-3 w-32 md:w-40" />
			</div>
			<div className="flex flex-wrap gap-1.5">
				{Array.from({ length: variantCount }).map((_, index) => (
					<Skeleton key={index} className="h-9 w-24 md:h-10 md:w-28" />
				))}
			</div>
			<Skeleton shape="pill" className="hidden h-12 w-full md:block" />
		</div>
	);
}

/**
 * Streams the uncached live price / stock rows and hands the merged
 * product to the selector. A nested `VariantProvider` keeps the selector's
 * variant ids consistent with the live rows (admin may have recreated
 * variants since the shell was cached); the outer provider drives the
 * cached-shell consumers (grade showcase).
 */
async function LiveVariantSelector({ product, slug, brandName }: { product: Product; slug: string; brandName: string }) {
	const liveVariants = await getProductLiveCommerce(slug);
	const liveProduct = mergeProductWithLiveCommerce(product, liveVariants);
	return (
		<VariantProvider product={liveProduct}>
			<VariantSelector product={liveProduct} brandName={brandName} />
		</VariantProvider>
	);
}

/* ─────────────────────── Related-products slots ─────────────────────── */

// `getProductsPageCached` shares results cross-request (30s) and dedupes in-flight.
async function loadRelatedProducts(product: Product): Promise<Product[]> {
	const { products: relatedRaw } = await getProductsPageCached({
		categorySlug: product.categorySlug,
		brandSlugs: [product.brandSlug],
		limit: RELATED_PRODUCTS_POOL,
	});
	return relatedRaw.filter((candidate) => candidate.id !== product.id).slice(0, RELATED_PRODUCTS_DISPLAY_COUNT);
}

const RELATED_GRID_CLASS = "grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 md:mt-6 md:grid-cols-4 md:gap-5";

async function RelatedRail({ product, brandName }: { product: Product; brandName: string }) {
	const related = await loadRelatedProducts(product);
	if (related.length === 0) {
		return (
			<p className="rounded-[var(--radius-lg)] border border-dashed border-[var(--color-ink-200)] bg-[var(--color-canvas-deep)]/40 px-4 py-8 text-center text-[13px] text-[var(--color-ink-500)] md:mt-6 md:px-6 md:py-10 md:text-[14px]">
				No more products from {brandName} right now.
			</p>
		);
	}
	return (
		<div className={`reveal-scroll-list ${RELATED_GRID_CLASS}`}>
			{related.map((relatedProduct) => (
				<div key={relatedProduct.id} className="reveal reveal-scroll reveal-rise h-full">
					<ProductCard product={relatedProduct} />
				</div>
			))}
		</div>
	);
}

function RelatedRailSkeleton() {
	return (
		<div className={RELATED_GRID_CLASS}>
			{Array.from({ length: RELATED_PRODUCTS_DISPLAY_COUNT }).map((_, index) => (
				<ProductCardSkeleton key={index} />
			))}
		</div>
	);
}

/* ─────────────────────── Static layout pieces ─────────────────────── */

interface BreadcrumbsProps {
	categorySlug: string;
	categoryLabel: string;
	brandName: string;
	brandFilterHref: string;
	modelName: string;
}

function Breadcrumbs({ categorySlug, categoryLabel, brandName, brandFilterHref, modelName }: BreadcrumbsProps) {
	return (
		<nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-[var(--color-ink-500)] sm:gap-1.5 sm:text-sm">
			<Link href="/" className="hover:text-[var(--color-ink-800)]">
				Home
			</Link>
			<ChevronRight size={14} aria-hidden className="shrink-0" />
			<Link href={categoryHref(categorySlug)} className="hover:text-[var(--color-ink-800)]">
				{categoryLabel}
			</Link>
			<ChevronRight size={14} aria-hidden className="shrink-0" />
			<Link href={brandFilterHref} className="hover:text-[var(--color-ink-800)]">
				{brandName}
			</Link>
			<ChevronRight size={14} aria-hidden className="shrink-0" />
			<span className="text-[var(--color-ink-800)]">{modelName}</span>
		</nav>
	);
}
