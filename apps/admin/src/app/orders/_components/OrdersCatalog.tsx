"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ShoppingCart } from "lucide-react";
import { useAdminPermissions } from "@/lib/permissionsContext";
import { useNavigationTransition } from "@/lib/navigation/navigationProgress";
import { WorkspaceEmptyPane, WorkspaceFilterChip, WorkspaceFrame, WorkspacePaneHeader, WorkspaceSearchField, WorkspaceSidebarNavItem } from "@/components/shared/workspaceUi";
import { InfiniteScrollSentinel } from "@/components/shared/InfiniteScrollSentinel";
import { Skeleton } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { useInfiniteList } from "@/lib/useInfiniteList";
import { useDeferredCounts } from "@/lib/useDeferredCounts";
import { useUrlParams } from "@/lib/url/useUrlParams";
import type { ListResponse } from "@/lib/api/listOptions";
import type { AdminOrdersCounts } from "@/lib/cached";
import { classNames, formatPrice, scheduleStateUpdate } from "@store/shared";
import type { AdminOrderSummary } from "@/types/models";
import { OrderDetailPanel } from "./OrderDetailPanel";
import { OrderListItem } from "./OrderListItem";
import { SEARCH_DEBOUNCE_MS, STATUS_LABELS, STATUS_OPTIONS, type StatusFilter } from "./ordersCatalogConstants";

interface OrdersCatalogProps {
	initial: ListResponse<AdminOrderSummary>;
}

export function OrdersCatalog(props: OrdersCatalogProps) {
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

	const statusParam = searchParams.get("status");
	const statusFilter: StatusFilter = statusParam && (STATUS_OPTIONS as readonly string[]).includes(statusParam) ? (statusParam as StatusFilter) : "all";
	const urlQuery = searchParams.get("query") ?? "";
	const [searchInput, setSearchInput] = useState(urlQuery);

	const listParams = useMemo<Record<string, string>>(() => {
		const next: Record<string, string> = {};
		if (statusFilter !== "all") {
			next.status = statusFilter;
		}
		if (urlQuery) {
			next.query = urlQuery;
		}
		return next;
	}, [statusFilter, urlQuery]);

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
			if (fromUrl && orders.some((order) => order.id === fromUrl)) {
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
								<WorkspaceSearchField value={searchInput} onChange={setSearchInput} placeholder="Search orders…" aria-label="Search orders" className="w-full" />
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
									title={urlQuery.trim() ? "No matching orders" : "No orders in this view"}
									description={urlQuery.trim() ? "Try a different search or status filter." : "Orders will appear here when customers checkout."}
								/>
							</li>
						) : (
							<>
								{orders.map((order) => (
									<li key={order.id} className="reveal">
										<OrderListItem order={order} isActive={order.id === activeOrderId} onSelect={() => setActiveOrderUrl(order.id)} />
									</li>
								))}
								<InfiniteScrollSentinel hasMore={hasMore} isLoadingMore={isLoadingMore} hasError={hasError} onLoadMore={loadMore} />
							</>
						)}
					</ul>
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
