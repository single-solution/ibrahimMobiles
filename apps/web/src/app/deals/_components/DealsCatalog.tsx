"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { DealsOffersPanel } from "@/app/deals/_components/DealsOffersPanel";
import { ShopProductFeed } from "@/components/shared/ShopProductFeed";
import { ProductGridSkeleton } from "@/components/shared/ProductCardSkeleton";
import { FILTER_PARAM_KEYS } from "@/lib/core/filterParams";
import type { ProductPage } from "@/lib/core";
import { SHOP_CATEGORY_GRID_CLASS } from "@/lib/catalog/shopListingGrid";
import { filterProductsForOffer } from "@/lib/pricing/productOfferMatch";
import { useActiveOffers } from "@/lib/pricing/useActiveOffers";
import type { Offer } from "@store/shared";

interface DealsCatalogProps {
	catalogDeals: Offer[];
	productPage: ProductPage;
}

const DEALS_PRODUCT_API_PARAMS = {
	[FILTER_PARAM_KEYS.inStock]: "1",
	[FILTER_PARAM_KEYS.sort]: "recently-updated",
} as const;

function buildOfferProductsUrl(offerSlug: string, pageSize: number): string {
	const params = new URLSearchParams({
		offer: offerSlug,
		[FILTER_PARAM_KEYS.inStock]: "1",
		[FILTER_PARAM_KEYS.sort]: "recently-updated",
		limit: String(pageSize),
		page: "1",
	});
	return `/api/products?${params.toString()}`;
}

function syncOfferHash(slug: string): void {
	if (typeof window === "undefined") {
		return;
	}
	const url = new URL(window.location.href);
	url.hash = slug;
	window.history.replaceState(window.history.state, "", url.toString());
}

function resolveInitialDealSlug(catalogDeals: Offer[]): string | null {
	if (catalogDeals.length === 0) {
		return null;
	}
	if (typeof window !== "undefined") {
		const hashSlug = window.location.hash.slice(1);
		if (catalogDeals.some((offer) => offer.slug === hashSlug)) {
			return hashSlug;
		}
	}
	return catalogDeals[0]?.slug ?? null;
}

export function DealsCatalog({ catalogDeals, productPage }: DealsCatalogProps) {
	const { offers: activeOffers } = useActiveOffers();
	const [selectedSlug, setSelectedSlug] = useState<string | null>(() => resolveInitialDealSlug(catalogDeals));
	/** Last successful `/api/products?offer=…` page, tagged with the slug it belongs to. */
	const [fetched, setFetched] = useState<{ slug: string; page: ProductPage } | null>(null);
	/** Slug whose offer-products fetch failed (cleared on retry). */
	const [failedSlug, setFailedSlug] = useState<string | null>(null);
	const [retryToken, setRetryToken] = useState(0);

	// Fall back to the first deal when the seeded list no longer has the selection.
	const activeSlug = selectedSlug && catalogDeals.some((offer) => offer.slug === selectedSlug) ? selectedSlug : (catalogDeals[0]?.slug ?? null);
	const activeOffer = catalogDeals.find((offer) => offer.slug === activeSlug) ?? null;

	// Instant preview from the SSR seed while the offer's own page loads.
	const previewPage = useMemo<ProductPage>(() => {
		const rules = activeOffers.find((offer) => offer.id === activeOffer?.id);
		if (!rules) {
			return productPage;
		}
		const previewProducts = filterProductsForOffer(productPage.products, rules, productPage.products.length);
		return { ...productPage, products: previewProducts, total: previewProducts.length, page: 1, pageCount: 1 };
	}, [activeOffers, activeOffer?.id, productPage]);

	const displayInitial = activeSlug && fetched?.slug === activeSlug ? fetched.page : previewPage;
	const hasLoadError = activeSlug !== null && failedSlug === activeSlug;
	const isLoadingProducts = activeSlug !== null && fetched?.slug !== activeSlug && !hasLoadError;

	const handleActiveSlugChange = useCallback((slug: string) => {
		setSelectedSlug(slug);
	}, []);

	// Mirror the selected deal into `#slug` (shareable, survives reloads).
	useEffect(() => {
		if (activeSlug) {
			syncOfferHash(activeSlug);
		}
	}, [activeSlug]);

	useEffect(() => {
		if (!activeSlug) {
			return;
		}

		let cancelled = false;
		void (async () => {
			try {
				const response = await fetch(buildOfferProductsUrl(activeSlug, productPage.pageSize));
				if (!response.ok) {
					throw new Error(`offer products failed: ${response.status}`);
				}
				const nextPage = (await response.json()) as ProductPage;
				if (!cancelled) {
					setFetched({ slug: activeSlug, page: nextPage });
				}
			} catch {
				// The SSR-seeded preview stays visible; surface a retry below it.
				if (!cancelled) {
					setFailedSlug(activeSlug);
				}
			}
		})();

		return () => {
			cancelled = true;
		};
	}, [activeSlug, productPage.pageSize, retryToken]);

	const retryOfferProducts = useCallback(() => {
		setFailedSlug(null);
		setRetryToken((token) => token + 1);
	}, []);

	const productApiParams = activeSlug ? { ...DEALS_PRODUCT_API_PARAMS, offer: activeSlug } : DEALS_PRODUCT_API_PARAMS;

	return (
		<>
			{catalogDeals.length > 0 ? (
				<section className="pt-2 pb-6 md:pt-4 md:pb-8">
					<DealsOffersPanel catalogDeals={catalogDeals} activeSlug={activeSlug} onActiveSlugChange={handleActiveSlugChange} />

					{activeOffer ? (
						<h2 className="mb-4 mt-6 text-[15px] font-semibold tracking-tight text-[var(--color-ink-900)] md:mb-5 md:mt-8 md:text-2xl">{activeOffer.title} products</h2>
					) : null}

					{hasLoadError ? (
						<p role="status" className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--color-ink-500)]">
							Couldn&rsquo;t load every product in this deal.
							<button
								type="button"
								onClick={retryOfferProducts}
								className="tap focus-ring rounded-[var(--radius-sm)] font-semibold text-[var(--color-accent-800)] underline underline-offset-2"
							>
								Try again
							</button>
						</p>
					) : null}

					{isLoadingProducts && displayInitial.products.length === 0 ? (
						<ProductGridSkeleton count={productPage.pageSize} className={SHOP_CATEGORY_GRID_CLASS} />
					) : (
						<ShopProductFeed
							key={activeSlug ?? "deals"}
							initialPage={displayInitial}
							categoryLabel="products"
							apiParams={productApiParams}
							gridClassName={SHOP_CATEGORY_GRID_CLASS}
						/>
					)}
				</section>
			) : (
				<section className="pt-2 pb-6 md:pt-4 md:pb-8">
					<ShopProductFeed initialPage={displayInitial} categoryLabel="products" apiParams={DEALS_PRODUCT_API_PARAMS} gridClassName={SHOP_CATEGORY_GRID_CLASS} />
				</section>
			)}
		</>
	);
}
