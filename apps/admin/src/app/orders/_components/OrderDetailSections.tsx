"use client";

import { formatPrice, formatStoreDateTime, formatWarrantyPeriod } from "@store/shared";
import type { AdminOrder, AdminActivityEntry } from "@/types/models";
import { ActivityDetailGrid } from "@/components/shared/ActivityDetailGrid";
import { formatActivityAction } from "@/lib/activityLabels";

export function OrderLineItemsSection({ order }: { order: AdminOrder }) {
	return (
		<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
			<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Line items</p>
			<div className="mt-2 overflow-x-auto">
				<table className="w-full text-left text-sm text-[var(--color-ink-800)]">
					<thead>
						<tr className="border-b border-[var(--color-ink-100)] text-[10px] uppercase tracking-[0.14em] text-[var(--color-ink-500)]">
							<th className="pb-2 font-semibold">Product</th>
							<th className="pb-2 text-right font-semibold">Qty</th>
							<th className="pb-2 text-right font-semibold">Unit Price</th>
							<th className="pb-2 text-right font-semibold">Total</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-[var(--color-ink-100)]">
						{order.items.map((line) => (
							<tr key={line.id}>
								<td className="py-2 pr-2">
									<div className="font-semibold text-[var(--color-ink-900)]">{line.productName}</div>
									<div className="text-xs text-[var(--color-ink-500)]">{line.variantSummary}</div>
									{typeof line.warrantyDays === "number" ? (
										<div className="text-[11px] text-[var(--color-ink-500)]">Warranty: {formatWarrantyPeriod(line.warrantyDays)}</div>
									) : null}
									{line.serials && line.serials.length > 0 ? <div className="font-mono text-[11px] text-[var(--color-ink-600)]">IMEI / S/N: {line.serials.join(", ")}</div> : null}
								</td>
								<td className="py-2 pl-2 text-right">{line.quantity}</td>
								<td className="py-2 pl-2 text-right">{formatPrice(line.unitPriceRupees)}</td>
								<td className="py-2 pl-2 text-right font-semibold">{formatPrice(line.unitPriceRupees * line.quantity)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<div className="mt-3 space-y-1 border-t border-[var(--color-ink-100)] pt-3 text-sm">
				<TotalRow label="Subtotal" value={formatPrice(order.totals.subtotalRupees)} />
				<TotalRow label="Shipping" value={formatPrice(order.totals.shippingRupees)} />
				{order.totals.discountRupees > 0 ? <TotalRow label="Discount" value={`-${formatPrice(order.totals.discountRupees)}`} /> : null}
				{(order.totals.paymentSurchargeRupees ?? 0) > 0 ? <TotalRow label="Cash handling" value={`+${formatPrice(order.totals.paymentSurchargeRupees!)}`} /> : null}
				<TotalRow label="Total" value={formatPrice(order.totals.totalRupees)} strong />
			</div>
		</section>
	);
}

export function OrderActivityTimeline({ activity }: { activity: AdminActivityEntry[] }) {
	return (
		<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
			<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)] mb-3">Timeline History</p>
			<ol className="space-y-3">
				{activity.map((entry) => (
					<li key={entry.id} className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-3 py-2 text-sm">
						<div className="mb-1 flex items-center justify-between">
							<span className="font-medium text-[var(--color-ink-900)]">{formatActivityAction(entry.action)}</span>
							<span className="text-xs text-[var(--color-ink-500)]">{formatStoreDateTime(entry.createdAt)}</span>
						</div>
						{entry.actorName ? (
							<p className="text-xs text-[var(--color-ink-600)] mb-1">
								By {entry.actorName} ({entry.actorRole})
							</p>
						) : null}
						{entry.detail ? (
							<div className="mt-2 text-xs">
								<ActivityDetailGrid detail={entry.detail} />
							</div>
						) : null}
					</li>
				))}
			</ol>
		</section>
	);
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
	return (
		<div className="flex items-baseline justify-between gap-2">
			<span className="text-[var(--color-ink-500)]">{label}</span>
			<span className={strong ? "text-base font-semibold text-[var(--color-ink-900)]" : "font-medium text-[var(--color-ink-800)]"}>{value}</span>
		</div>
	);
}
