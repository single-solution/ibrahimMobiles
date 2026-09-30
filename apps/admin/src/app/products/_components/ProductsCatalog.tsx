"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

import { CatalogSearchField } from "@/components/shared/catalogWorkspaceUi";
import { InfiniteScrollSentinel } from "@/components/shared/InfiniteScrollSentinel";
import { Table } from "@/components/ui/Table";
import { WorkspaceCatalogPaneHeader, WorkspaceFrame, WorkspaceReadOnlyBanner } from "@/components/shared/workspaceUi";
import { useAdminPermissions } from "@/lib/permissionsContext";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { FilterOption } from "@/components/ui/FilterDropdown";
import { LucideIconRenderer } from "@/components/icons/LucideIconRenderer";
import { CatalogWorkspaceSkeleton } from "@/components/loading/CatalogWorkspaceSkeleton";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import type { ProductWizardCatalog } from "@/lib/products/loadProductWizardCatalog";
import type { ProductListPage } from "@/lib/server/productListQuery";
import { useInfiniteList } from "@/lib/useInfiniteList";
import { useProductEditPanelUrl } from "./useProductEditPanelUrl";
import { syncAfterPendingUrl, useUrlParams } from "@/lib/url/useUrlParams";
import type { AdminProductSummary } from "@/types/models";

import { ProductCreateWizard } from "./ProductCreateWizard";
import { buildCategoryNav, CategorySidebar } from "./ProductsCategorySidebar";
import { ProductsFilterBar } from "./ProductsFilterBar";
import { ProductsCsvTools } from "./ProductsCsvTools";
import { useProductTableColumns } from "./useProductTableColumns";
import {
	DEFAULT_FILTERS,
	filtersEqual,
	filtersToUrlPatch,
	hasActiveFilters,
	matchesQuery,
	readFiltersFromUrl,
	type ProductFilters,
	type ProductPanel,
} from "./productsCatalogFilters";

// The edit drawer carries the variant editor, structured-content
// editor, and image upload — together by far the heaviest client modules on
// this page. Dynamic-import + render-on-demand keeps that JS out of the
// initial /products bundle. Once a drawer opens it stays mounted, so close
// animations and form state are preserved across subsequent opens.
import type { ProductEditStep } from "./ProductEditDrawer";
import { scheduleStateUpdate } from "@store/shared";
import { useStoreSettings } from "@store/ui";

const ProductEditDrawer = dynamic(
	() =>
		import("./ProductEditDrawer").then((mod) => ({
			default: mod.ProductEditDrawer,
		})),
	{ ssr: false },
);

interface ProductsCatalogProps {
	/** SSR first page for the URL's category + search + filters (with facet counts). */
	initial: ProductListPage;
	/** Non-archived product count per category slug. */
	categoryCounts: Record<string, number>;
	catalog: ProductWizardCatalog;
}

const PANEL_TO_STEP: Record<ProductPanel, ProductEditStep> = {
	details: 1,
	variants: 2,
	seo: 3,
};

/** Debounce before a typed search is pushed to the URL (which refetches the seed). */
const SEARCH_DEBOUNCE_MS = 300;

export function ProductsCatalog(props: ProductsCatalogProps) {
	return (
		<Suspense fallback={<CatalogWorkspaceSkeleton />}>
			<ProductsCatalogInner {...props} />
		</Suspense>
	);
}

function ProductsCatalogInner({ initial, categoryCounts, catalog }: ProductsCatalogProps) {
	const store = useStoreSettings();
	const publicUrl = store.publicSiteUrl;
	const router = useRouter();
	const { searchParams, replace } = useUrlParams();
	const toast = useToast();
	const { can } = useAdminPermissions();
	const canCreate = can("product_create");
	const canUpdate = can("product_update");
	const canDelete = can("product_delete");

	// The server resolved the category the seed was built for (URL or default).
	const selectedCategorySlug = initial.categorySlug;
	const [deleteTarget, setDeleteTarget] = useState<AdminProductSummary | null>(null);
	const [categoryQuery, setCategoryQuery] = useState("");
	const [productQuery, setProductQuery] = useState(searchParams.get("q") ?? "");
	const [filters, setFilters] = useState<ProductFilters>(DEFAULT_FILTERS);
	// URL sync uses pending refs + scheduleStateUpdate to avoid replace loops.
	const pendingCategoryQueryRef = useRef<string | null>(null);
	const pendingDeleteIdRef = useRef<string | null>(null);
	const pendingFiltersRef = useRef<ProductFilters | null>(null);

	// Listing identity — read from the URL so it always matches the SSR seed
	// (search params and the fresh seed update together when navigation lands).
	const urlQuery = searchParams.get("q") ?? "";
	const listParams = useMemo(
		() => ({
			category: selectedCategorySlug ?? "",
			q: urlQuery,
			brand: searchParams.get("brand") ?? "",
			grade: searchParams.get("grade") ?? "",
			stock: searchParams.get("stock") ?? "",
			status: searchParams.get("status") ?? "",
			featured: searchParams.get("featured") ?? "",
			photos: searchParams.get("photos") ?? "",
		}),
		[searchParams, selectedCategorySlug, urlQuery],
	);
	const {
		items: products,
		total,
		hasMore,
		isLoadingMore,
		hasError,
		loadMore,
		patchItem,
		removeItem,
	} = useInfiniteList<AdminProductSummary>({
		endpoint: "/api/products",
		initial,
		params: listParams,
	});

	const { editState, editDrawerMounted, openEdit, closePanels, clearEditState } = useProductEditPanelUrl(canUpdate, searchParams, replace);

	// Debounced search → URL → SSR seed refetch (single source of truth).
	useEffect(() => {
		if (productQuery.trim() === urlQuery) {
			return;
		}
		const id = setTimeout(() => {
			replace({ q: productQuery.trim() || null });
		}, SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(id);
	}, [productQuery, urlQuery, replace]);

	useEffect(() => {
		const fromUrl = searchParams.get("cq") ?? "";
		if (!syncAfterPendingUrl(pendingCategoryQueryRef, fromUrl || null)) return;
		setCategoryQuery(fromUrl);
	}, [searchParams]);

	// URL → filter state sync. We re-parse every filter dimension on each
	// searchParams change. A pending-snapshot guard (`pendingFiltersRef`)
	// skips this sync until the URL catches up to the patch we just
	// pushed, mirroring the pattern used for `cq` and `delete`.
	useEffect(() => {
		const parsed = readFiltersFromUrl(new URLSearchParams(searchParams.toString()));
		const pending = pendingFiltersRef.current;
		if (pending) {
			if (filtersEqual(parsed, pending)) {
				pendingFiltersRef.current = null;
			} else {
				return;
			}
		}
		scheduleStateUpdate(() => {
			setFilters((current) => (filtersEqual(current, parsed) ? current : parsed));
		});
	}, [searchParams]);

	useEffect(() => {
		const deleteId = searchParams.get("delete");
		if (!syncAfterPendingUrl(pendingDeleteIdRef, deleteId)) return;
		scheduleStateUpdate(() => {
			if (!deleteId) {
				setDeleteTarget(null);
				return;
			}
			const match = products.find((row) => row.id === deleteId);
			setDeleteTarget(match ?? null);
		});
	}, [searchParams, products]);

	const setCategoryQueryUrl = useCallback(
		(query: string) => {
			const trimmed = query.trim();
			pendingCategoryQueryRef.current = trimmed || null;
			setCategoryQuery(query);
			replace({ cq: trimmed || null });
		},
		[replace],
	);

	const updateFilters = useCallback(
		(patch: Partial<ProductFilters>) => {
			const next: ProductFilters = {
				brands: patch.brands ?? filters.brands,
				grades: patch.grades ?? filters.grades,
				stock: patch.stock ?? filters.stock,
				status: patch.status ?? filters.status,
				featured: patch.featured ?? filters.featured,
				photos: patch.photos ?? filters.photos,
			};
			pendingFiltersRef.current = next;
			setFilters(next);
			replace(filtersToUrlPatch(next));
		},
		[filters, replace],
	);

	const clearFilters = useCallback(() => {
		updateFilters(DEFAULT_FILTERS);
	}, [updateFilters]);

	const openDeleteConfirm = useCallback(
		(product: AdminProductSummary) => {
			pendingDeleteIdRef.current = product.id;
			setDeleteTarget(product);
			replace({ delete: product.id });
		},
		[replace],
	);

	const closeDeleteConfirm = useCallback(() => {
		pendingDeleteIdRef.current = null;
		setDeleteTarget(null);
		replace({ delete: null });
	}, [replace]);

	const totalProductCount = useMemo(() => Object.values(categoryCounts).reduce((sum, count) => sum + count, 0), [categoryCounts]);

	const categoryNav = useMemo(() => buildCategoryNav(catalog.categories, categoryCounts), [catalog.categories, categoryCounts]);

	const selectCategory = useCallback(
		(slug: string) => {
			// Brand and grade are category-scoped: an Apple brand under Phones
			// doesn't exist under Accessories, so leaving the chip active
			// after a switch would silently exclude every product. Stock,
			// status, featured, and photos are catalog-wide so they survive.
			const nextFilters: ProductFilters = {
				...filters,
				brands: [],
				grades: [],
			};
			pendingFiltersRef.current = nextFilters;
			setFilters(nextFilters);
			replace({ category: slug, brand: null, grade: null });
		},
		[filters, replace],
	);

	const selectedNav = categoryNav.find((row) => row.category.slug === selectedCategorySlug);

	const filteredCategoryNav = useMemo(() => {
		if (!categoryQuery.trim()) return categoryNav;
		return categoryNav.filter(({ category }) => matchesQuery([category.label, category.slug].filter(Boolean).join(" "), categoryQuery));
	}, [categoryNav, categoryQuery]);

	useEffect(() => {
		if (!categoryQuery.trim() || filteredCategoryNav.length === 0) return;
		const stillVisible = filteredCategoryNav.some((row) => row.category.slug === selectedCategorySlug);
		if (!stillVisible) {
			scheduleStateUpdate(() => {
				selectCategory(filteredCategoryNav[0].category.slug);
			});
		}
	}, [categoryQuery, filteredCategoryNav, selectedCategorySlug, selectCategory]);

	// Brand / grade options come from the wizard catalog for the active
	// category; counts are server facets over category + search.
	const brandOptions = useMemo<FilterOption[]>(() => {
		if (!selectedCategorySlug) return [];
		const brands = catalog.brandsByCategory[selectedCategorySlug] ?? [];
		return brands.map((brand) => ({ value: brand.slug, label: brand.name, count: initial.facets.brands[brand.slug] ?? 0 }));
	}, [catalog.brandsByCategory, initial.facets.brands, selectedCategorySlug]);

	const gradeOptions = useMemo<FilterOption[]>(() => {
		if (!selectedCategorySlug) return [];
		const grades = catalog.gradesByCategory[selectedCategorySlug] ?? [];
		return grades.map((grade) => ({ value: grade.slug, label: grade.label, count: initial.facets.grades[grade.slug] ?? 0 }));
	}, [catalog.gradesByCategory, initial.facets.grades, selectedCategorySlug]);

	const filtersActive = hasActiveFilters(filters);

	async function handleDelete() {
		if (!deleteTarget) return;
		const deletedId = deleteTarget.id;
		const deletedName = deleteTarget.name;
		try {
			await apiFetch(`/api/products/${deletedId}`, {
				method: "DELETE",
			});
			toast.success(`Deleted "${deletedName}"`);
			// Reset all related state + URL params in ONE replace() call. The
			// previous code called closeDeleteConfirm() + closePanels() back to
			// back, so both used the same memoised `params` snapshot — the
			// second replace resurrected `?delete=ID`, the URL→state effect
			// fired, and the confirm dialog reopened on top of the success
			// toast. One batched patch avoids the race.
			pendingDeleteIdRef.current = null;
			setDeleteTarget(null);
			clearEditState();
			removeItem(deletedId);
			replace({
				delete: null,
				product: null,
				panel: null,
				vgrade: null,
				vuid: null,
			});
			router.refresh();
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Failed to delete product.");
		}
	}

	const handleVisibilityChanged = useCallback(
		(productId: string, isActive: boolean) => {
			patchItem(productId, { isActive });
			router.refresh();
		},
		[patchItem, router],
	);
	const tableColumns = useProductTableColumns({ publicUrl, canUpdate, canDelete, openEdit, openDeleteConfirm, onVisibilityChanged: handleVisibilityChanged });

	return (
		<>
			<WorkspaceFrame minHeight={false}>
				{!canUpdate ? <WorkspaceReadOnlyBanner message="Read-only — you can browse products but not edit listings or variants." /> : null}
				<div className="flex min-h-0 flex-1 flex-col lg:flex-row">
					<CategorySidebar
						items={filteredCategoryNav}
						selectedSlug={selectedCategorySlug}
						onSelect={selectCategory}
						categoryQuery={categoryQuery}
						onCategoryQueryChange={setCategoryQueryUrl}
						isFiltered={categoryQuery.trim().length > 0}
					/>

					<div className="flex min-h-0 min-w-0 flex-1 flex-col">
						<WorkspaceCatalogPaneHeader
							title={
								selectedNav ? (
									<div className="flex min-w-0 items-center gap-1.5">
										<LucideIconRenderer name={selectedNav.category.icon} size={14} strokeWidth={2.2} className="shrink-0 text-[var(--color-accent-700)]" aria-hidden />
										<h2 className="truncate text-xs font-semibold text-[var(--color-ink-900)]">{selectedNav.category.label}</h2>
									</div>
								) : (
									<h2 className="text-xs font-semibold text-[var(--color-ink-900)]">Products</h2>
								)
							}
							subtitle={selectedNav ? `${total} shown · ${selectedNav.totalCount} total${filtersActive || urlQuery ? " · filtered" : ""}` : "Select a category to manage products."}
							search={
								<CatalogSearchField
									value={productQuery}
									onChange={setProductQuery}
									placeholder="Search products…"
									aria-label="Search products"
									className="min-w-0 flex-1 sm:max-w-[14rem] sm:flex-none"
								/>
							}
							action={
								<div className="flex items-center gap-1">
									<ProductsCsvTools />
									{canCreate ? (
										<Suspense fallback={null}>
											<ProductCreateWizard catalog={catalog} variant="toolbar" />
										</Suspense>
									) : null}
								</div>
							}
							filters={
								<ProductsFilterBar
									filters={filters}
									brandOptions={brandOptions}
									gradeOptions={gradeOptions}
									filtersActive={filtersActive}
									onChange={updateFilters}
									onClear={clearFilters}
								/>
							}
						/>

						<div className="flex min-h-0 flex-1 flex-col p-2 [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none [&_table]:text-xs [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-[10px]">
							<Table
								fillHeight
								rows={products}
								columns={tableColumns}
								rowKey={(product) => product.id}
								// Server pages replace the table's own client pagination.
								pageSize={Number.MAX_SAFE_INTEGER}
								rowsFooter={{
									mobile: <InfiniteScrollSentinel hasMore={hasMore} isLoadingMore={isLoadingMore} hasError={hasError} onLoadMore={loadMore} />,
									desktop: <InfiniteScrollSentinel as="div" hasMore={hasMore} isLoadingMore={isLoadingMore} hasError={hasError} onLoadMore={loadMore} />,
								}}
								emptyState={
									totalProductCount === 0
										? canCreate
											? "No products yet. Click New product to add one."
											: "No products yet."
										: urlQuery || filtersActive
											? "No products match your search or filters."
											: "No products in this category."
								}
							/>
						</div>
					</div>
				</div>
			</WorkspaceFrame>

			{editDrawerMounted && editState ? (
				<ProductEditDrawer productId={editState.productId} step={PANEL_TO_STEP[editState.panel]} catalog={catalog} isOpen onClose={closePanels} onSaved={() => router.refresh()} />
			) : null}

			<ConfirmDialog
				isOpen={deleteTarget !== null}
				title="Delete product?"
				message={
					<>
						Permanently delete <strong>{deleteTarget?.name}</strong> and all its variants?
					</>
				}
				tone="danger"
				confirmLabel="Delete"
				onConfirm={handleDelete}
				onCancel={closeDeleteConfirm}
			/>
		</>
	);
}
