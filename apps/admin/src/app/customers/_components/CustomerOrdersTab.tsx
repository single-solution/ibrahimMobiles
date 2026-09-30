"use client";

import Link from "next/link";
import { StatusPill } from "@/components/shared/StatusPill";
import { STATUS_LABELS, STATUS_TONE } from "@/app/orders/_components/ordersCatalogConstants";
import { formatPrice, formatTimeAgo } from "@store/shared";
import type { AdminOrderSummary } from "@/types/models";

export function CustomerOrdersTab({ orders, compact }: { orders: AdminOrderSummary[]; compact?: boolean }) {
	if (orders.length === 0) {
		return (
			<p className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-ink-200)] px-4 py-8 text-center text-xs text-[var(--color-ink-500)]">No orders yet.</p>
		);
	}
	return (
		<ul className="space-y-2">
			{orders.map((order) => (
				<li key={order.id}>
					<Link
						href={`/orders?order=${order.id}`}
						className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-3 py-2.5 text-sm transition-colors hover:bg-[var(--color-canvas-deep)]"
					>
						<span className="min-w-0">
							<span className="font-semibold text-[var(--color-ink-900)]">{order.orderNumber}</span>
							{!compact ? (
								<StatusPill tone={STATUS_TONE[order.status] ?? "neutral"} className="ml-2">
									{STATUS_LABELS[order.status] ?? order.status}
								</StatusPill>
							) : null}
							<span className="ml-2 text-[10px] text-[var(--color-ink-500)]">
								{formatTimeAgo(order.placedAt)} · {order.itemCount} item
								{order.itemCount === 1 ? "" : "s"}
							</span>
						</span>
						<span className="font-semibold text-[var(--color-ink-900)]">{formatPrice(order.totalRupees)}</span>
					</Link>
				</li>
			))}
		</ul>
	);
}
