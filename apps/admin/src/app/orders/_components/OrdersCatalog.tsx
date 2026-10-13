"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, ListChecks, ShoppingCart, SlidersHorizontal } from "lucide-react";
import { useAdminPermissions } from "@/lib/permissionsContext";
import { useNavigationTransition } from "@/lib/navigation/navigationProgress";
import { WorkspaceEmptyPane, WorkspaceFilterChip, WorkspaceFrame, WorkspacePaneHeader, WorkspaceSearchField, WorkspaceSidebarNavItem } from "@/components/shared/workspaceUi";
import { InfiniteScrollSentinel } from "@/components/shared/InfiniteScrollSentinel";
import { Skeleton } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { useMarkSidebarSectionSeen } from "@/lib/sidebarSummaryContext";
import { useInfiniteList } from "@/lib/useInfiniteList";
import { useDeferredCounts } from "@/lib/useDeferredCounts";
import { useUrlParams } from "@/lib/url/useUrlParams";
import type { ListResponse } from "@/lib/api/listOptions";
import type { AdminOrdersCounts } from "@/lib/cached";
import { classNames, formatPrice, scheduleStateUpdate } from "@store/shared";
import type { AdminOrderSummary } from "@/types/models";
import { OrderDetailPanel } from "./OrderDetailPanel";
import { OrderListItem } from "./OrderListItem";
import { OrdersBulkBar } from "./OrdersBulkBar";
import { OrdersFilterPanel, type OrdersFilterValues } from "./OrdersFilterPanel";
import { countActiveOrderFilters, ORDER_LIST_PARAM_KEYS } from "@/lib/orders/orderListParams";

/** Mirrors `BULK_ORDER_LIMIT` (server-enforced). */
const BULK_SELECTION_LIMIT = 100;
import { SEARCH_DEBOUNCE_MS, STATUS_LABELS, STATUS_OPTIONS, type StatusFilter } from "./ordersCatalogConstants";

interface OrdersCatalogProps {
	initial: ListResponse<AdminOrderSummary>;
}

export function OrdersCatalog(props: OrdersCatalogProps) {
	// Visiting the list clears this admin's sidebar badge (per-admin watermark).
	useMarkSidebarSectionSeen("orders");
	return (
		<Suspense fallback={null}>
			<OrdersCatalogInner {...props} />
		</Suspense>
	);
}

function OrdersCatalogInner({ initial }: OrdersCatalogProps) {
	const router = useRouter();
	const searchParams = useSearchParams();
	const { startNavigation } = useNavigationTransition();
	const { replace } = useUrlParams();
	const { can } = useAdminPermissions();
	const canUpdate = can("order_update");
	const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
	// A deep link (`/orders?order=<id>` from a notification, customer or dashboard)
	// opens that order even when it isn't on the (cached) first list page.
	const deepLinkedOrderId = useRef(searchParams.get("order"));

	const canExport = can("data_export");
	const statusParam = searchParams.get("status") ?? "";
	// `status` may be a comma list (multi-select filter); the sidebar highlights a single status.
	const selectedStatuses = useMemo(() => statusParam.split(",").filter((status) => (STATUS_OPTIONS as readonly string[]).includes(status)), [statusParam]);
	const statusFilter: StatusFilter = selectedStatuses.length === 1 ? (selectedStatuses[0] as StatusFilter) : "all";
	const urlQuery = searchParams.get("query") ?? "";
	const [searchInput, setSearchInput] = useState(urlQuery);
	const [isFilterOpen, setIsFilterOpen] = useState(false);
	const [isSelecting, setIsSelecting] = useState(false);
	const [selectedIds, setSelectedIds] = useState<string[]>([]);

	const filterValues = useMemo<OrdersFilterValues>(
		() => ({
			statuses: selectedStatuses,
			payment: searchParams.get("payment") ?? "",
			delivery: searchParams.get("delivery") ?? "",
			city: searchParams.get("city") ?? "",
			from: searchParams.get("from") ?? "",
			to: searchParams.get("to") ?? "",
		}),
		[searchParams, selectedStatuses],
	);
	const activeFilterCount = countActiveOrderFilters({
		...filterValues,
		search: urlQuery,
		payment: filterValues.payment || null,
		delivery: filterValues.delivery || null,
		city: filterValues.city || null,
		from: filterValues.from || null,
		to: filterValues.to || null,
		customerId: null,
	});

	// Every server-side filter param in the URL drives the list (and the CSV export).
	const listParams = useMemo<Record<string, string>>(() => {
		const next: Record<string, string> = {};
		for (const key of ORDER_LIST_PARAM_KEYS) {
			const value = searchParams.get(key);
			if (value) {
				next[key] = value;
			}
		}
		return next;
	}, [searchParams]);
	const exportHref = `/api/orders/export${Object.keys(listParams).length > 0 ? `?${new URLSearchParams(listParams).toString()}` : ""}`;

	const toggleSelected = useCallback((id: string) => {
		setSelectedIds((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));
	}, []);

	const {
		items: orders,
		total,
		hasMore,
		isLoadingMore,
		hasError,
		loadMore,
	} = useInfiniteList<AdminOrderSummary>({
		endpoint: "/api/orders",
		initial,
		params: listParams,
	});

	// Collection-wide status counts + revenue stream in after first paint.
	const { counts, isLoading: countsLoading } = useDeferredCounts<AdminOrdersCounts>("/api/orders/counts", initial);

	// Debounced search → URL → SSR seed refetch (single source of truth).
	useEffect(() => {
		if (searchInput === urlQuery) {
			return;
		}
		const id = setTimeout(() => {
			replace({ query: searchInput || null });
		}, SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(id);
	}, [searchInput, urlQuery, replace]);

	const setStatusFilter = useCallback(
		(status: StatusFilter) => {
			replace({ status: status === "all" ? null : status });
		},
		[replace],
	);

	const setActiveOrderUrl = useCallback(
		(id: string | null) => {
			setActiveOrderId(id);
			if (id) {
				// Intentionally best-effort: "seen" only clears the unread dot.
				void apiFetch(`/api/orders/${id}/seen`, { method: "POST" }).catch(() => {});
			}
			const params = new URLSearchParams(searchParams.toString());
			if (id) {
				params.set("order", id);
			} else {
				params.delete("order");
			}
			const query = params.toString();
			const url = query ? `/orders?${query}` : "/orders";
			startNavigation(() => router.replace(url, { scroll: false }));
		},
		[router, searchParams, startNavigation],
	);

	const clearActiveOrder = useCallback(() => {
		setActiveOrderUrl(null);
	}, [setActiveOrderUrl]);

	useEffect(() => {
		scheduleStateUpdate(() => {
			const fromUrl = searchParams.get("order");
			if (fromUrl && (fromUrl === deepLinkedOrderId.current || orders.some((order) => order.id === fromUrl))) {
				setActiveOrderId(fromUrl);
				return;
			}
			if (orders.length === 0) {
				if (activeOrderId !== null) {
					setActiveOrderUrl(null);
				}
				return;
			}
			const stillVisible = activeOrderId !== null && orders.some((order) => order.id === activeOrderId);
			if (stillVisible) return;
			const preferDesktop = typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
			setActiveOrderUrl(preferDesktop ? orders[0].id : null);
		});
	}, [activeOrderId, orders, searchParams, setActiveOrderUrl]);

	return (
		<WorkspaceFrame>
			<div className="flex min-h-0 flex-1 flex-col lg:flex-row">
				<aside className="hidden shrink-0 flex-col border-b border-[var(--color-ink-100)] bg-[var(--color-canvas)] p-2.5 lg:flex lg:w-44 lg:border-b-0 lg:border-r xl:w-48">
					<p className="pb-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Status</p>
					<nav aria-label="Order status views" className="-mx-1 flex-1 overflow-y-auto">
						<ul className="flex flex-col gap-0.5">
							<WorkspaceSidebarNavItem
								label="All orders"
								count={counts ? counts.total : countsLoading ? null : undefined}
								isActive={statusFilter === "all"}
								onClick={() => setStatusFilter("all")}
							/>
							{STATUS_OPTIONS.map((status) => (
								<WorkspaceSidebarNavItem
									key={status}
									label={STATUS_LABELS[status]}
									count={counts ? (counts.byStatus[status] ?? 0) : countsLoading ? null : undefined}
									isActive={statusFilter === status}
									onClick={() => setStatusFilter(status)}
								/>
							))}
						</ul>
					</nav>
					<div className="mt-3 space-y-2 border-t border-[var(--color-ink-100)] pt-3 text-[10px] text-[var(--color-ink-500)]">
						<p>
							{counts ? (
								<span className="font-semibold text-[var(--color-ink-800)]">{counts.total}</span>
							) : countsLoading ? (
								<Skeleton shape="text" className="inline-block h-3 w-8 align-middle" />
							) : (
								<span className="font-semibold text-[var(--color-ink-800)]">—</span>
							)}{" "}
							orders
						</p>
						<p>
							{counts ? (
								<span className="font-semibold text-[var(--color-ink-800)]">{counts.pending}</span>
							) : countsLoading ? (
								<Skeleton shape="text" className="inline-block h-3 w-8 align-middle" />
							) : (
								<span className="font-semibold text-[var(--color-ink-800)]">—</span>
							)}{" "}
							awaiting payment
						</p>
						<p>
							{counts ? (
								<span className="font-semibold text-[var(--color-ink-800)]">{formatPrice(counts.netRevenueRupees)}</span>
							) : countsLoading ? (
								<Skeleton shape="text" className="inline-block h-3 w-16 align-middle" />
							) : (
								<span className="font-semibold text-[var(--color-ink-800)]">—</span>
							)}{" "}
							net revenue
						</p>
					</div>
				</aside>

				<section
					className={classNames(
						"flex w-full shrink-0 flex-col border-b border-[var(--color-ink-100)] lg:w-[min(340px,38%)] lg:max-w-sm lg:border-b-0 lg:border-r",
						activeOrderId && "hidden lg:flex",
					)}
				>
					<WorkspacePaneHeader
						iconElement={<ShoppingCart size={15} />}
						title="Orders"
						action={
							<div className="flex items-center gap-1">
								{canExport ? (
									<a
										href={exportHref}
										download
										className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-md)] px-1.5 text-[11px] font-semibold text-[var(--color-ink-600)] hover:bg-[var(--color-canvas-deep)] hover:text-[var(--color-ink-900)]"
										title="Download the orders in this view as CSV"
									>
										<Download size={12} aria-hidden /> CSV
									</a>
								) : null}
								<button
									type="button"
									aria-pressed={isSelecting}
									onClick={() => {
										setIsSelecting((current) => !current);
										setSelectedIds([]);
									}}
									className={classNames(
										"inline-flex h-7 items-center gap-1 rounded-[var(--radius-md)] px-1.5 text-[11px] font-semibold",
										isSelecting ? "bg-[var(--color-accent-100)] text-[var(--color-accent-800)]" : "text-[var(--color-ink-600)] hover:bg-[var(--color-canvas-deep)]",
									)}
								>
									<ListChecks size={12} aria-hidden /> Select
								</button>
							</div>
						}
						subtitle={
							<>
								{orders.length} of {total} ·{" "}
								{counts ? (
									`${formatPrice(counts.netRevenueRupees)} net revenue`
								) : countsLoading ? (
									<Skeleton shape="text" className="inline-block h-2.5 w-16 align-middle" />
								) : (
									"net revenue —"
								)}
							</>
						}
						search={
							<>
								<div className="flex items-center gap-1.5">
									<WorkspaceSearchField
										value={searchInput}
										onChange={setSearchInput}
										placeholder="Order #, name, phone, city…"
										aria-label="Search orders"
										className="min-w-0 flex-1"
									/>
									<button
										type="button"
										aria-expanded={isFilterOpen}
										onClick={() => setIsFilterOpen((current) => !current)}
										className={classNames(
											"inline-flex h-9 shrink-0 items-center gap-1 rounded-[var(--radius-md)] border px-2 text-[11px] font-semibold",
											activeFilterCount > 0 || isFilterOpen
												? "border-[var(--color-accent-300)] bg-[var(--color-accent-50)] text-[var(--color-accent-800)]"
												: "border-[var(--color-ink-200)] text-[var(--color-ink-600)] hover:bg-[var(--color-canvas-deep)]",
										)}
									>
										<SlidersHorizontal size={12} aria-hidden /> Filters{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ""}
									</button>
								</div>
								{isFilterOpen ? <OrdersFilterPanel values={filterValues} onChange={replace} /> : null}
								<div className="flex flex-wrap gap-1 lg:hidden" role="group" aria-label="Status filter">
									<WorkspaceFilterChip compact label="All" isActive={statusFilter === "all"} onClick={() => setStatusFilter("all")} />
									{STATUS_OPTIONS.map((status) => (
										<WorkspaceFilterChip key={status} compact label={STATUS_LABELS[status]} isActive={statusFilter === status} onClick={() => setStatusFilter(status)} />
									))}
								</div>
							</>
						}
					/>
					<ul className="reveal-stagger min-h-0 flex-1 overflow-y-auto">
						{orders.length === 0 ? (
							<li className="px-4 py-6">
								<WorkspaceEmptyPane
									iconElement={<ShoppingCart size={22} />}
									title={urlQuery.trim() || activeFilterCount > 0 ? "No matching orders" : "No orders in this view"}
									description={urlQuery.trim() || activeFilterCount > 0 ? "Try a different search or clear some filters." : "Orders will appear here when customers checkout."}
								/>
							</li>
						) : (
							<>
								{isSelecting ? (
									<li className="flex items-center gap-2 border-b border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-3 py-1.5 text-[11px] text-[var(--color-ink-600)]">
										<input
											type="checkbox"
											aria-label="Select all loaded orders"
											checked={orders.length > 0 && orders.every((order) => selectedIds.includes(order.id))}
											onChange={(event) => setSelectedIds(event.target.checked ? orders.slice(0, BULK_SELECTION_LIMIT).map((order) => order.id) : [])}
										/>
										Select all loaded ({Math.min(orders.length, BULK_SELECTION_LIMIT)})
									</li>
								) : null}
								{orders.map((order) => (
									<li key={order.id} className={classNames("reveal", isSelecting && "flex items-stretch")}>
										{isSelecting ? (
											<label className="flex shrink-0 items-center border-b border-[var(--color-ink-100)] pl-3">
												<input
													type="checkbox"
													aria-label={`Select order ${order.orderNumber}`}
													checked={selectedIds.includes(order.id)}
													disabled={!selectedIds.includes(order.id) && selectedIds.length >= BULK_SELECTION_LIMIT}
													onChange={() => toggleSelected(order.id)}
												/>
											</label>
										) : null}
										<div className="min-w-0 flex-1">
											<OrderListItem order={order} isActive={order.id === activeOrderId} onSelect={() => setActiveOrderUrl(order.id)} />
										</div>
									</li>
								))}
								<InfiniteScrollSentinel hasMore={hasMore} isLoadingMore={isLoadingMore} hasError={hasError} onLoadMore={loadMore} />
							</>
						)}
					</ul>
					{isSelecting && selectedIds.length > 0 ? (
						<OrdersBulkBar selectedIds={selectedIds} canUpdate={canUpdate} onClear={() => setSelectedIds([])} onChanged={() => startNavigation(() => router.refresh())} />
					) : null}
				</section>

				<section className={classNames("flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--color-canvas)]", !activeOrderId && "hidden lg:flex")}>
					{activeOrderId ? (
						<OrderDetailPanel orderId={activeOrderId} onBack={clearActiveOrder} canUpdate={canUpdate} />
					) : (
						<WorkspaceEmptyPane
							iconElement={<ShoppingCart size={22} />}
							title="Select an order"
							description="Choose an order from the list to review items, update status, and manage fulfillment."
						/>
					)}
				</section>
			</div>
		</WorkspaceFrame>
	);
}
