"use client";

import { StatusPill } from "@/components/shared/StatusPill";
import { classNames, formatPrice, formatTimeAgo } from "@store/shared";
import type { AdminOrderSummary } from "@/types/models";
import { STATUS_LABELS, STATUS_TONE } from "./ordersCatalogConstants";

export function OrderListItem({ order, isActive, onSelect }: { order: AdminOrderSummary; isActive: boolean; onSelect: () => void }) {
	return (
		<button
			type="button"
			onClick={onSelect}
			className={classNames(
				"tap flex w-full border-b border-[var(--color-ink-100)] px-3 py-2.5 text-left transition-colors",
				isActive ? "bg-[var(--color-accent-50)]" : "hover:bg-[var(--color-canvas-deep)]",
			)}
		>
			<span className="min-w-0 flex-1">
				<span className="flex items-center justify-between gap-2">
					<span className="truncate text-sm font-semibold text-[var(--color-ink-900)]">{order.orderNumber}</span>
					<StatusPill tone={STATUS_TONE[order.status] ?? "neutral"} className="shrink-0">
						{STATUS_LABELS[order.status] ?? order.status}
					</StatusPill>
				</span>
				<span className="mt-0.5 block truncate text-xs text-[var(--color-ink-600)]">
					{order.customer.name} · {order.itemCount} item{order.itemCount === 1 ? "" : "s"}
				</span>
				<span className="mt-1 flex items-center justify-between gap-1.5">
					<span className="text-[10px] tabular-nums text-[var(--color-ink-400)]">{formatTimeAgo(order.placedAt)}</span>
					<span className="text-xs font-semibold text-[var(--color-ink-900)]">{formatPrice(order.totalRupees)}</span>
				</span>
			</span>
		</button>
	);
}
