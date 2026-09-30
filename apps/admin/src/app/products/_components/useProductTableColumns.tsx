"use client";

import { useMemo } from "react";
import { ExternalLink, EyeOff, Star } from "lucide-react";
import { classNames, formatPrice, seoScoreTone } from "@store/shared";

import type { TableColumn } from "@/components/ui/Table";
import type { AdminProductSummary } from "@/types/models";

import type { ProductPanel } from "./productsCatalogFilters";
import { ProductRowEditMenu } from "./ProductRowEditMenu";
import { ProductFlagBadge, ProductStockCell, ProductThumb, ProductVisibilityToggle } from "./ProductsTableCells";

interface ProductTableColumnsArgs {
	publicUrl: string;
	canUpdate: boolean;
	canDelete: boolean;
	openEdit: (id: string, panel: ProductPanel) => void;
	openDeleteConfirm: (product: AdminProductSummary) => void;
	onVisibilityChanged: (productId: string, isActive: boolean) => void;
}

/**
 * Column definitions for the products table.
 *
 * Cell containers may wrap so content never overflows its column; only the
 * atomic pills/badges and the product name stay on a single line (the name
 * truncates within its 18rem cap). Flags render as icon-only badges next to
 * the name, and stock is one compact cell.
 */
export function useProductTableColumns({
	publicUrl,
	canUpdate,
	canDelete,
	openEdit,
	openDeleteConfirm,
	onVisibilityChanged,
}: ProductTableColumnsArgs): TableColumn<AdminProductSummary>[] {
	return useMemo(
		(): TableColumn<AdminProductSummary>[] => [
			{
				id: "product",
				header: "Product",
				sortable: true,
				sortAccessor: (product) => product.name,
				cell: (product) => {
					const productUrl = `${publicUrl}/${product.categorySlug}/${product.slug}`;

					return (
						<div className="flex min-w-0 items-center gap-3">
							<ProductThumb product={product} />
							<div className="flex min-w-0 max-w-[18rem] flex-col py-1">
								<div className="flex items-center gap-1.5">
									<span className="truncate text-xs font-semibold text-[var(--color-ink-900)]" title={product.name || "Untitled product"}>
										{product.name || "Untitled product"}
									</span>
									<a
										href={productUrl}
										target="_blank"
										rel="noopener noreferrer"
										title="Open in storefront"
										className="shrink-0 rounded p-0.5 text-[var(--color-ink-400)] transition-colors hover:text-[var(--color-accent-700)]"
									>
										<ExternalLink size={12} strokeWidth={2.2} aria-hidden />
									</a>
									{product.isFeatured ? (
										<ProductFlagBadge label="Featured" tone="dark">
											<Star size={10} strokeWidth={2.4} />
										</ProductFlagBadge>
									) : null}
									{!product.isActive ? (
										<ProductFlagBadge label="Disabled on storefront" tone="warn">
											<EyeOff size={10} strokeWidth={2.4} />
										</ProductFlagBadge>
									) : null}
								</div>
								<div className="flex items-center gap-2">
									<span className="truncate text-[11px] text-[var(--color-ink-500)]">
										{product.brand.name || product.brand.slug || "No Brand"} • {product.categorySlug}
									</span>
									{product.seoScore !== undefined && (
										<span
											className={classNames(
												"rounded-full px-1.5 py-0.5 text-[9px] font-bold tabular-nums whitespace-nowrap shrink-0",
												seoScoreTone(product.seoScore) === "success"
													? "bg-positive-100 text-positive-800"
													: seoScoreTone(product.seoScore) === "warn"
														? "bg-caution-100 text-caution-800"
														: "bg-danger-100 text-danger-800",
											)}
											title="SEO Score"
										>
											SEO: {product.seoScore}
										</span>
									)}
								</div>
							</div>
						</div>
					);
				},
			},
			{
				id: "grades",
				header: "Grades",
				hideOnMobile: true,
				width: "12rem",
				cell: (product) => (
					<div className="flex flex-wrap justify-center gap-1">
						{product.gradeSlugs.length === 0 ? (
							<span className="text-[11px] text-[var(--color-ink-400)]">—</span>
						) : (
							product.gradeSlugs.map((grade) => (
								<span
									key={grade}
									className="inline-flex items-center rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-[var(--color-ink-600)] shadow-sm"
								>
									{grade}
								</span>
							))
						)}
					</div>
				),
			},
			{
				id: "stock",
				header: "Stock",
				hideOnMobile: true,
				width: "7rem",
				sortable: true,
				// No-variants sort last; otherwise sort by raw in-stock count and use
				// total variant count as a tiebreaker so identical in-stock numbers
				// stay ordered by catalog size rather than randomly.
				sortAccessor: (product) => (product.variantCount === 0 ? -1 : product.inStockCount + product.variantCount * 0.001),
				cell: (product) => <ProductStockCell product={product} />,
			},
			{
				id: "price",
				header: "Price",
				width: "9rem",
				sortable: true,
				sortAccessor: (product) => product.minPriceRupees ?? 0,
				cell: (product) => {
					if (product.minPriceRupees === undefined) {
						return <span className="whitespace-nowrap text-xs font-semibold text-[var(--color-ink-900)]">—</span>;
					}

					const hasRange = product.maxPriceRupees !== undefined && product.maxPriceRupees > product.minPriceRupees;

					return (
						<div className="flex flex-col items-center">
							<span className="whitespace-nowrap text-xs font-semibold tabular-nums text-[var(--color-ink-900)]">{formatPrice(product.minPriceRupees)}</span>
							{hasRange && <span className="whitespace-nowrap text-[10px] tabular-nums text-[var(--color-ink-500)]">– {formatPrice(product.maxPriceRupees!)}</span>}
						</div>
					);
				},
			},
			{
				id: "storefront",
				header: "Live",
				hideOnMobile: true,
				width: "3.5rem",
				cell: (product) => (
					<div className="flex justify-center">
						<ProductVisibilityToggle productId={product.id} productName={product.name} isActive={product.isActive} onUpdated={onVisibilityChanged} />
					</div>
				),
			},
			{
				id: "actions",
				header: "Actions",
				cell: (product) => (
					<ProductRowEditMenu
						canUpdate={canUpdate}
						canDelete={canDelete}
						onEditProduct={() => openEdit(product.id, "details")}
						onManageVariants={() => openEdit(product.id, "variants")}
						onEditSeo={() => openEdit(product.id, "seo")}
						onDelete={() => openDeleteConfirm(product)}
					/>
				),
			},
		],
		[publicUrl, canUpdate, canDelete, openEdit, openDeleteConfirm, onVisibilityChanged],
	);
}
