"use client";

import Link from "next/link";
import { History, TrendingUp } from "lucide-react";
import { classNames, formatPrice, type Product, type StoredImage } from "@store/shared";

import { productHref } from "@/lib/catalog/productPaths";

/** Presentational pieces of the search overlay (hits, empty/loading/no-result states). */

export interface SearchResult {
	id: string;
	slug: string;
	categorySlug: string;
	name: string;
	brandSlug: string;
	brandName: string;
	image: StoredImage | null;
	variantCount: number;
	fromPriceRupees: number;
}

/** Skeleton placeholder rows shown while results load. */
const SKELETON_PLACEHOLDER_ROWS = 4;

interface SearchHitProps {
	result: SearchResult;
	onNavigate: () => void;
	/** When set, the hit is a combobox `option` (typed-query results). */
	optionId?: string;
	isActive?: boolean;
}

export function SearchHit({ result, onNavigate, optionId, isActive = false }: SearchHitProps) {
	const href = result.categorySlug && result.slug ? productHref({ categorySlug: result.categorySlug, slug: result.slug }) : "/";
	const thumb = result.image?.variants.thumb ?? null;

	return (
		<li role={optionId ? "none" : undefined}>
			<Link
				href={href}
				onClick={onNavigate}
				id={optionId}
				role={optionId ? "option" : undefined}
				aria-selected={optionId ? isActive : undefined}
				prefetch={false}
				className={classNames(
					"focus-ring flex items-center gap-3 rounded-[var(--radius-lg)] bg-[var(--color-canvas-deep)] px-3 py-3 active:bg-[var(--color-surface-muted)]",
					isActive && "ring-2 ring-[var(--color-ink-900)]",
				)}
			>
				<span className="product-media-well grid size-12 shrink-0 place-items-center rounded-[var(--radius-md)] bg-[var(--color-surface)] text-xs font-semibold uppercase text-[var(--color-ink-500)]">
					{thumb ? (
						// eslint-disable-next-line @next/next/no-img-element -- search thumbnail, no need for next/image
						<img src={thumb} alt="" className="size-full object-cover" loading="lazy" />
					) : (
						(result.brandName || result.name).charAt(0).toUpperCase()
					)}
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-1.5">
						<p className="truncate text-sm font-semibold text-[var(--color-ink-900)]">{result.name}</p>
						<span className="shrink-0 rounded-[var(--radius-md)] bg-[var(--color-canvas)] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-[var(--color-ink-500)]">
							{result.brandName}
						</span>
					</div>
					<p className="truncate text-xs text-[var(--color-ink-500)]">
						{result.variantCount} option{result.variantCount === 1 ? "" : "s"}
						{result.fromPriceRupees > 0 ? ` · from ${formatPrice(result.fromPriceRupees)}` : ""}
					</p>
				</div>
			</Link>
		</li>
	);
}

interface SearchEmptyStateProps {
	hints: string[];
	recentSearches: string[];
	recentProducts: SearchResult[];
	onPick: (value: string) => void;
	onNavigate: () => void;
}

export function SearchEmptyState({ hints, recentSearches, recentProducts, onPick, onNavigate }: SearchEmptyStateProps) {
	if (hints.length === 0 && recentSearches.length === 0 && recentProducts.length === 0) {
		return null;
	}
	return (
		<div className="space-y-8">
			{recentSearches.length > 0 && (
				<div>
					<h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-ink-500)]">
						<History size={12} />
						Recent searches
					</h3>
					<div className="sheet-stagger mt-3 flex flex-wrap gap-2">
						{recentSearches.map((search) => (
							<button
								key={search}
								type="button"
								onClick={() => onPick(search)}
								className={classNames(
									"tap rounded-[var(--radius-full)] border border-[var(--color-ink-200)] bg-[var(--color-canvas-deep)] px-3.5 py-2 text-sm font-medium text-[var(--color-ink-700)] active:bg-[var(--color-surface-muted)]",
								)}
							>
								{search}
							</button>
						))}
					</div>
				</div>
			)}

			{hints.length > 0 && (
				<div>
					<h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-ink-500)]">
						<TrendingUp size={12} />
						Suggested
					</h3>
					<div className="sheet-stagger mt-3 flex flex-wrap gap-2">
						{hints.map((hint) => (
							<button
								key={hint}
								type="button"
								onClick={() => onPick(hint)}
								className={classNames(
									"tap rounded-[var(--radius-full)] border border-[var(--color-ink-200)] bg-[var(--color-canvas-deep)] px-3.5 py-2 text-sm font-medium text-[var(--color-ink-700)] active:bg-[var(--color-surface-muted)]",
								)}
							>
								{hint}
							</button>
						))}
					</div>
				</div>
			)}

			{recentProducts.length > 0 && (
				<div>
					<h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-ink-500)]">Recent products</h3>
					<ul className="sheet-stagger mt-3 space-y-1.5">
						{recentProducts.map((result) => (
							<SearchHit key={result.id} result={result} onNavigate={onNavigate} />
						))}
					</ul>
				</div>
			)}
		</div>
	);
}

export function toSearchResult(product: Product): SearchResult {
	const minPrice = product.variants.length ? Math.min(...product.variants.map((variant) => variant.priceRupees)) : 0;
	return {
		id: product.id,
		slug: product.slug,
		categorySlug: product.categorySlug,
		name: product.name,
		brandSlug: product.brandSlug,
		brandName: product.brandName,
		image: product.images?.[0] ?? null,
		variantCount: product.variants.length,
		fromPriceRupees: minPrice,
	};
}

export function SearchSkeleton() {
	return (
		<ul aria-busy className="space-y-1.5">
			{Array.from({ length: SKELETON_PLACEHOLDER_ROWS }).map((_, index) => (
				<li key={index} className="flex items-center gap-3 rounded-[var(--radius-lg)] bg-[var(--color-canvas-deep)] px-3 py-3">
					<span className="skeleton size-12 shrink-0" />
					<div className="flex-1 space-y-1.5">
						<span className="skeleton block h-3 w-2/3" />
						<span className="skeleton block h-2 w-1/3" />
					</div>
				</li>
			))}
		</ul>
	);
}

interface NoResultsProps {
	query: string;
	onSearchAll: () => void;
	/** The search request itself failed (network / 5xx) — offer a retry instead of "no matches". */
	onRetry?: () => void;
}

export function NoResults({ query, onSearchAll, onRetry }: NoResultsProps) {
	return (
		<div className="mx-auto max-w-xs pt-12 text-center">
			{onRetry ? (
				<>
					<p className="text-base font-semibold text-[var(--color-ink-800)]">Couldn&rsquo;t search right now</p>
					<p className="mt-1 text-sm text-[var(--color-ink-500)]">Check your connection and try again.</p>
					<button
						type="button"
						onClick={onRetry}
						className="mt-4 mr-2 inline-flex items-center gap-1 rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-4 py-2 text-[13px] font-semibold text-[var(--color-ink-800)] hover:border-[var(--color-ink-300)]"
					>
						Try again
					</button>
				</>
			) : (
				<>
					<p className="text-base font-semibold text-[var(--color-ink-800)]">No matches for &ldquo;{query}&rdquo;</p>
					<p className="mt-1 text-sm text-[var(--color-ink-500)]">Try a brand, a model, or a category like &ldquo;accessories&rdquo; or &ldquo;smartphones&rdquo;.</p>
				</>
			)}
			<button
				type="button"
				onClick={onSearchAll}
				className="mt-4 inline-flex items-center gap-1 rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-4 py-2 text-[13px] font-semibold text-[var(--color-ink-800)] hover:border-[var(--color-ink-300)]"
			>
				Search all products →
			</button>
		</div>
	);
}
