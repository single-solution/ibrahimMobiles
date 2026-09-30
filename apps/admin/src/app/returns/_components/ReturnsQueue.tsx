"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { classNames, formatTimeAgo, RETURN_REQUEST_STATUS_LABELS, RETURN_REQUEST_STATUSES, RETURN_REQUEST_TYPE_LABELS, RETURN_REQUEST_TYPES } from "@store/shared";
import { InfiniteScrollSentinel } from "@/components/shared/InfiniteScrollSentinel";
import { StatusPill } from "@/components/shared/StatusPill";
import { WorkspaceEmptyPane, WorkspaceFilterChip, WorkspaceFrame, WorkspacePaneHeader, WorkspaceSearchField } from "@/components/shared/workspaceUi";
import { useAdminPermissions } from "@/lib/permissionsContext";
import { useNavigationTransition } from "@/lib/navigation/navigationProgress";
import { useInfiniteList } from "@/lib/useInfiniteList";
import { useUrlParams } from "@/lib/url/useUrlParams";
import type { ListResponse } from "@/lib/api/listOptions";
import type { AdminReturnRequestSummary } from "@/lib/serializers/returnRequest";
import { ReturnRequestDetail } from "./ReturnRequestDetail";
import { RETURN_STATUS_TONE } from "./returnsUi";

const SEARCH_DEBOUNCE_MS = 300;
const STATUS_FILTERS = ["open", "all", ...RETURN_REQUEST_STATUSES] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

function statusFilterLabel(filter: StatusFilter): string {
	if (filter === "open") return "Open";
	if (filter === "all") return "All";
	return RETURN_REQUEST_STATUS_LABELS[filter];
}

export function ReturnsQueue(props: { initial: ListResponse<AdminReturnRequestSummary> }) {
	return (
		<Suspense fallback={null}>
			<ReturnsQueueInner {...props} />
		</Suspense>
	);
}

function ReturnsQueueInner({ initial }: { initial: ListResponse<AdminReturnRequestSummary> }) {
	const router = useRouter();
	const searchParams = useSearchParams();
	const { startNavigation } = useNavigationTransition();
	const { replace } = useUrlParams();
	const { can } = useAdminPermissions();
	const canUpdate = can("returns_update");
	const canRefund = can("order_refund");

	const statusParam = searchParams.get("status") ?? "open";
	const statusFilter: StatusFilter = (STATUS_FILTERS as readonly string[]).includes(statusParam) ? (statusParam as StatusFilter) : "open";
	const typeParam = searchParams.get("type") ?? "";
	const typeFilter = (RETURN_REQUEST_TYPES as readonly string[]).includes(typeParam) ? typeParam : "";
	const urlQuery = searchParams.get("query") ?? "";
	const activeId = searchParams.get("request");
	const [searchInput, setSearchInput] = useState(urlQuery);

	const listParams = useMemo<Record<string, string>>(() => {
		const next: Record<string, string> = { status: statusFilter };
		if (typeFilter) next.type = typeFilter;
		if (urlQuery) next.query = urlQuery;
		return next;
	}, [statusFilter, typeFilter, urlQuery]);

	const { items, total, hasMore, isLoadingMore, hasError, loadMore, patchItem } = useInfiniteList<AdminReturnRequestSummary>({
		endpoint: "/api/return-requests",
		initial,
		params: listParams,
	});

	useEffect(() => {
		if (searchInput === urlQuery) return;
		const id = setTimeout(() => replace({ query: searchInput || null }), SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(id);
	}, [searchInput, urlQuery, replace]);

	const setActive = useCallback(
		(id: string | null) => {
			const params = new URLSearchParams(searchParams.toString());
			if (id) params.set("request", id);
			else params.delete("request");
			const query = params.toString();
			startNavigation(() => router.replace(query ? `/returns?${query}` : "/returns", { scroll: false }));
		},
		[router, searchParams, startNavigation],
	);

	return (
		<WorkspaceFrame>
			<div className="flex min-h-0 flex-1 flex-col lg:flex-row">
				<section
					className={classNames(
						"flex w-full shrink-0 flex-col border-b border-[var(--color-ink-100)] lg:w-[min(380px,40%)] lg:border-b-0 lg:border-r",
						activeId && "hidden lg:flex",
					)}
				>
					<WorkspacePaneHeader
						iconElement={<RotateCcw size={15} />}
						title="Returns & warranty"
						subtitle={`${items.length} of ${total}`}
						search={
							<>
								<WorkspaceSearchField value={searchInput} onChange={setSearchInput} placeholder="Order no., customer or phone…" aria-label="Search claims" className="w-full" />
								<div className="flex flex-wrap gap-1" role="group" aria-label="Status filter">
									{STATUS_FILTERS.map((filter) => (
										<WorkspaceFilterChip
											key={filter}
											compact
											label={statusFilterLabel(filter)}
											isActive={statusFilter === filter}
											onClick={() => replace({ status: filter === "open" ? null : filter })}
										/>
									))}
								</div>
								<div className="flex flex-wrap gap-1" role="group" aria-label="Type filter">
									<WorkspaceFilterChip compact label="All types" isActive={!typeFilter} onClick={() => replace({ type: null })} />
									{RETURN_REQUEST_TYPES.map((type) => (
										<WorkspaceFilterChip key={type} compact label={RETURN_REQUEST_TYPE_LABELS[type]} isActive={typeFilter === type} onClick={() => replace({ type })} />
									))}
								</div>
							</>
						}
					/>
					<ul className="min-h-0 flex-1 overflow-y-auto">
						{items.length === 0 ? (
							<li className="px-4 py-6">
								<WorkspaceEmptyPane
									iconElement={<RotateCcw size={22} />}
									title="No claims in this view"
									description="Return, exchange and warranty requests from customers appear here."
								/>
							</li>
						) : (
							<>
								{items.map((item) => (
									<li key={item.id}>
										<button
											type="button"
											onClick={() => setActive(item.id)}
											className={classNames(
												"block w-full border-b border-[var(--color-ink-100)] px-4 py-3 text-left transition-colors hover:bg-[var(--color-canvas-deep)]",
												item.id === activeId && "bg-[var(--color-accent-50)]",
											)}
										>
											<div className="flex items-center justify-between gap-2">
												<p className="truncate text-sm font-semibold text-[var(--color-ink-900)]">
													{item.reference} · {item.orderNumber}
												</p>
												<StatusPill tone={RETURN_STATUS_TONE[item.status]}>{RETURN_REQUEST_STATUS_LABELS[item.status]}</StatusPill>
											</div>
											<p className="mt-0.5 truncate text-xs text-[var(--color-ink-600)]">
												{RETURN_REQUEST_TYPE_LABELS[item.type]} · {item.customer.name} · {item.itemsLabel}
											</p>
											<p className="mt-0.5 text-[11px] text-[var(--color-ink-500)]">{formatTimeAgo(item.createdAt)}</p>
										</button>
									</li>
								))}
								<InfiniteScrollSentinel hasMore={hasMore} isLoadingMore={isLoadingMore} hasError={hasError} onLoadMore={loadMore} />
							</>
						)}
					</ul>
				</section>

				<section className={classNames("flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--color-canvas)]", !activeId && "hidden lg:flex")}>
					{activeId ? (
						<ReturnRequestDetail
							key={activeId}
							requestId={activeId}
							canUpdate={canUpdate}
							canRefund={canRefund}
							onBack={() => setActive(null)}
							onChanged={(summary) => {
								patchItem(summary.id, { status: summary.status, updatedAt: summary.updatedAt });
								router.refresh();
							}}
						/>
					) : (
						<WorkspaceEmptyPane
							iconElement={<RotateCcw size={22} />}
							title="Select a claim"
							description="Review photos, approve or reject, receive the device and resolve the claim."
						/>
					)}
				</section>
			</div>
		</WorkspaceFrame>
	);
}
