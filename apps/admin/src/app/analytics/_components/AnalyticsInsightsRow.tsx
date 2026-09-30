"use client";

import { Flame, Search } from "lucide-react";
import type { AnalyticsSummary } from "@/lib/server/analyticsData";
import { classNames } from "@store/shared";

export function AnalyticsInsightsRow({ initialSummary, onOpenSearches }: { initialSummary: AnalyticsSummary; onOpenSearches: () => void }) {
	return (
		<div className="grid items-start gap-4 lg:grid-cols-2">
			{/* Search Queries Intelligence */}
			<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
				<div className="flex items-center justify-between border-b border-[var(--color-ink-100)] pb-3">
					<div>
						<div className="flex items-center gap-2">
							<span className="grid size-6 place-items-center rounded-[var(--radius-sm)] bg-[var(--color-accent-100)] text-[var(--color-accent-800)]">
								<Search size={13} strokeWidth={2.4} />
							</span>
							<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">Shopper Search Queries</h3>
						</div>
						<p className="mt-0.5 text-[11.5px] text-[var(--color-ink-500)]">Customer product demand & zero-result search opportunities.</p>
					</div>
					<button type="button" onClick={onOpenSearches} className="text-[11.5px] font-semibold text-[var(--color-accent-800)] hover:underline">
						View All
					</button>
				</div>

				<div className="mt-3 divide-y divide-[var(--color-ink-50)] text-xs">
					{initialSummary.topSearches.length === 0 ? <p className="py-2 text-[var(--color-ink-500)]">No data yet for this period.</p> : null}
					{initialSummary.topSearches.slice(0, 5).map((s, idx) => (
						<div key={idx} className="flex items-center justify-between py-2">
							<div className="flex items-center gap-2 min-w-0 pr-2">
								<span className="font-semibold text-[var(--color-ink-900)] truncate capitalize">&ldquo;{s.query}&rdquo;</span>
								{!s.hasResults && <span className="rounded bg-caution-50 border border-caution-200 px-1.5 py-0.2 text-[10px] font-bold text-caution-800">0 In Stock</span>}
							</div>
							<div className="text-right shrink-0">
								<span className="font-bold text-[var(--color-ink-900)] tabular-nums">{s.count} searches</span>
								<p className="text-[10.5px] text-[var(--color-ink-400)]">{s.lastSearched}</p>
							</div>
						</div>
					))}
				</div>
			</div>

			{/* Product Merchandising & Conversion Matrix */}
			<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
				<div className="flex items-center justify-between border-b border-[var(--color-ink-100)] pb-3">
					<div>
						<div className="flex items-center gap-2">
							<span className="grid size-6 place-items-center rounded-[var(--radius-sm)] bg-[var(--color-accent-100)] text-[var(--color-accent-800)]">
								<Flame size={13} strokeWidth={2.4} />
							</span>
							<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">Product Performance Matrix</h3>
						</div>
						<p className="mt-0.5 text-[11.5px] text-[var(--color-ink-500)]">Views vs. purchase conversion efficiency across catalog.</p>
					</div>
				</div>

				<div className="mt-3 divide-y divide-[var(--color-ink-50)] text-xs">
					{initialSummary.productMerch.length === 0 ? <p className="py-2 text-[var(--color-ink-500)]">No data yet for this period.</p> : null}
					{initialSummary.productMerch.map((p, idx) => (
						<div key={idx} className="flex items-center justify-between py-2">
							<div className="min-w-0 pr-3">
								<p className="font-semibold text-[var(--color-ink-900)] truncate">{p.title}</p>
								<p className="text-[11px] text-[var(--color-ink-500)]">
									{p.views} views · {p.orders} orders
								</p>
							</div>
							<div className="text-right shrink-0">
								<span
									className={classNames(
										"rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums",
										p.status === "hot" ? "bg-positive-100 text-positive-800" : "bg-caution-100 text-caution-800",
									)}
								>
									{p.conversionRate}% conv
								</span>
							</div>
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
