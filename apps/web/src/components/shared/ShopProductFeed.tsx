/**
 * Infinite-scroll product feed shared by the category listing, search
 * results, and deals surfaces. Wraps the presentational `ShopProductGrid`
 * (so the reveal cascade + filter-swap animation are untouched) over an
 * accumulating product list, and drives `GET /api/products` via
 * `useInfiniteProducts`. Auto-loads the next page when the bottom sentinel
 * nears the viewport (IntersectionObserver) with a visible "Load more"
 * button fallback and an end-of-results marker.
 */
"use client";

import { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

import { ResultsCountBar } from "./ResultsCountBar";
import { ShopProductsAreaFallback } from "./ShopListingSkeleton";
import { ShopProductGrid } from "./ShopProductGrid";
import { useInfiniteProducts } from "@/lib/core/useInfiniteProducts";
import { FILTER_PARAM_KEYS } from "@/lib/core/filterParams";
import type { ProductPage } from "@/lib/core";

interface ShopProductFeedProps {
	initialPage: ProductPage;
	categoryLabel: string;
	apiParams: Record<string, string>;
	priorityCount?: number;
	gridClassName?: string;
	/** Render a live "Showing 1–N of total" bar above the grid (search surface). */
	showResultsCount?: boolean;
	/**
	 * Query string `initialPage` was rendered for (`""` = static unfiltered
	 * seed). When set, URL filter changes are resolved client-side via
	 * `/api/products` instead of a server re-render. See `useInfiniteProducts`.
	 */
	initialQuery?: string;
}

/** How far above the viewport the sentinel pre-fetches the next page. */
const SENTINEL_ROOT_MARGIN = "600px 0px";

export function ShopProductFeed({ initialPage, categoryLabel, apiParams, priorityCount, gridClassName, showResultsCount = false, initialQuery }: ShopProductFeedProps) {
	const { products, total, hasMore, isLoadingMore, hasError, isRefreshing, loadMore } = useInfiniteProducts({
		initial: initialPage,
		apiParams,
		initialQuery,
	});

	const sentinelRef = useRef<HTMLDivElement | null>(null);
	const pathname = usePathname();
	const searchParams = useSearchParams();

	// Crawlable pagination: the "Load more" control is a real link to
	// `?page=N+1` (the server renders any page directly). With JS it is
	// intercepted and appends in place instead of navigating. The hook
	// mirrors the furthest loaded page into the URL, so `N` tracks it.
	const nextPageHref = useMemo(() => {
		const params = new URLSearchParams(searchParams?.toString() ?? "");
		const currentPage = Number.parseInt(params.get(FILTER_PARAM_KEYS.page) ?? "", 10);
		const basePage = Number.isFinite(currentPage) && currentPage > 0 ? currentPage : initialPage.page;
		params.set(FILTER_PARAM_KEYS.page, String(basePage + 1));
		return `${pathname}?${params.toString()}`;
	}, [pathname, searchParams, initialPage.page]);

	useEffect(() => {
		const node = sentinelRef.current;
		if (!node || !hasMore || hasError) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries[0]?.isIntersecting) {
					loadMore();
				}
			},
			{ rootMargin: SENTINEL_ROOT_MARGIN },
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [hasMore, hasError, loadMore]);

	if (isRefreshing) {
		return <ShopProductsAreaFallback />;
	}

	return (
		<div className="space-y-6">
			{showResultsCount ? <ResultsCountBar total={total} page={1} pageSize={products.length} /> : null}

			<ShopProductGrid products={products} categoryLabel={categoryLabel} priorityCount={priorityCount} gridClassName={gridClassName} />

			{hasMore ? (
				<div ref={sentinelRef} className="flex justify-center pt-2">
					<Link
						href={nextPageHref}
						prefetch={false}
						scroll={false}
						rel="next"
						onClick={(event) => {
							event.preventDefault();
							if (!isLoadingMore) {
								loadMore();
							}
						}}
						aria-disabled={isLoadingMore || undefined}
						className={`tap focus-ring inline-flex h-11 items-center gap-2 rounded-[var(--radius-full)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-5 text-sm font-semibold text-[var(--color-ink-800)] transition-colors hover:border-[var(--color-ink-300)]${isLoadingMore ? " pointer-events-none opacity-60" : ""}`}
					>
						{isLoadingMore ? (
							<>
								<Loader2 size={15} className="animate-spin" aria-hidden />
								Loading…
							</>
						) : hasError ? (
							"Retry"
						) : (
							<>
								Load more<span className="sr-only"> (next page)</span>
							</>
						)}
					</Link>
				</div>
			) : initialPage.pageCount > 1 && products.length > 0 ? (
				<p className="reveal-fade pt-2 text-center text-[13px] text-[var(--color-ink-500)]">You&rsquo;ve reached the end</p>
			) : null}
		</div>
	);
}
