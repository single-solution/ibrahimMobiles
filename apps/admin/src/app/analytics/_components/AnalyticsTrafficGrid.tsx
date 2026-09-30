"use client";

import { Layers, MapPin, Monitor, Smartphone, Tablet } from "lucide-react";
import { formatStoreNumber } from "@store/shared";
import type { AnalyticsSummary, FunnelSummary } from "@/lib/server/analyticsData";

export function AnalyticsTrafficGrid({
	initialSummary,
	initialFunnel,
	onOpenPages,
	onOpenReferrers,
}: {
	initialSummary: AnalyticsSummary;
	initialFunnel: FunnelSummary;
	onOpenPages: () => void;
	onOpenReferrers: () => void;
}) {
	return (
		<div className="grid items-start gap-4 xl:grid-cols-12">
			{/* LEFT COLUMN: Top Pages & Funnel (8 Cols) */}
			<div className="min-w-0 flex-1 space-y-4 xl:col-span-8">
				{/* Top Pages Table */}
				<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
					<div className="flex items-center justify-between border-b border-[var(--color-ink-100)] px-4 py-3">
						<div>
							<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">Top Storefront Pages & Landing Paths</h3>
							<p className="text-[11px] text-[var(--color-ink-500)]">Ranked by total pageviews and engagement duration.</p>
						</div>
						<button type="button" onClick={onOpenPages} className="text-[11.5px] font-semibold text-[var(--color-accent-800)] hover:underline">
							View all ({initialSummary.topPages.length})
						</button>
					</div>

					{initialSummary.topPages.length === 0 ? (
						<p className="py-8 text-center text-xs text-[var(--color-ink-400)]">No pageview data recorded yet.</p>
					) : (
						<div className="overflow-x-auto">
							<table className="w-full text-left text-xs">
								<thead>
									<tr className="border-b border-[var(--color-ink-100)] bg-[var(--color-surface-muted)] text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-ink-500)]">
										<th className="px-4 py-2">Page Path</th>
										<th className="px-3 py-2 text-right">Views</th>
										<th className="px-3 py-2 text-right">Avg Dwell</th>
										<th className="px-4 py-2 text-right">Bounce Rate</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-[var(--color-ink-100)]">
									{initialSummary.topPages.slice(0, 6).map((page, idx) => (
										<tr key={idx} className="transition-colors hover:bg-[var(--color-surface-muted)]/50">
											<td className="px-4 py-2.5">
												<p className="font-semibold text-[var(--color-ink-900)] truncate max-w-[280px] sm:max-w-md">{page.title || page.path}</p>
												<p className="font-mono text-[11px] text-[var(--color-ink-500)] truncate">{page.path}</p>
											</td>
											<td className="px-3 py-2.5 text-right font-bold tabular-nums text-[var(--color-ink-900)]">{formatStoreNumber(page.views)}</td>
											<td className="px-3 py-2.5 text-right tabular-nums text-[var(--color-ink-600)]">{page.avgDuration}s</td>
											<td className="px-4 py-2.5 text-right tabular-nums text-[var(--color-ink-600)]">{page.bounceRate}%</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
				</div>

				{/* Conversion Funnel */}
				<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
					<div className="flex items-center justify-between border-b border-[var(--color-ink-100)] pb-3">
						<div>
							<div className="flex items-center gap-2">
								<span className="grid size-6 place-items-center rounded-[var(--radius-sm)] bg-[var(--color-accent-100)] text-[var(--color-accent-800)]">
									<Layers size={13} strokeWidth={2.4} />
								</span>
								<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">E-Commerce Conversion Progression</h3>
							</div>
							<p className="mt-0.5 text-[11.5px] text-[var(--color-ink-500)]">Visualizing shopper drop-off across the buying journey.</p>
						</div>

						<div className="text-right">
							<span className="text-[11px] font-medium text-[var(--color-ink-500)]">Store Conversion</span>
							<p className="text-base font-bold text-[var(--color-accent-800)]">{initialFunnel.overallConversionRate}%</p>
						</div>
					</div>

					<div className="mt-4 space-y-3.5">
						{initialFunnel.stages.map((stage, idx) => (
							<div key={idx} className="space-y-1">
								<div className="flex items-center justify-between text-xs">
									<span className="font-semibold text-[var(--color-ink-900)]">{stage.name}</span>
									<div className="flex items-center gap-2">
										<span className="font-bold tabular-nums text-[var(--color-ink-900)]">{formatStoreNumber(stage.count)}</span>
										<span className="rounded bg-[var(--color-accent-100)] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--color-accent-900)]">{stage.conversionRate}%</span>
									</div>
								</div>
								<div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-ink-100)]">
									<div className="h-full rounded-full bg-[var(--color-accent-500)] transition-all duration-300" style={{ width: `${Math.max(stage.conversionRate, 3)}%` }} />
								</div>
							</div>
						))}
					</div>
				</div>
			</div>

			{/* RIGHT COLUMN: Channels, Cities & Tech (4 Cols) */}
			<div className="min-w-0 flex-1 space-y-4 xl:col-span-4">
				{/* Traffic Channels */}
				<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
					<div className="flex items-center justify-between border-b border-[var(--color-ink-100)] pb-3">
						<div>
							<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">Acquisition Channels</h3>
							<p className="text-[11px] text-[var(--color-ink-500)]">Where shoppers originate from.</p>
						</div>
						<button type="button" onClick={onOpenReferrers} className="text-[11.5px] font-semibold text-[var(--color-accent-800)] hover:underline">
							Details
						</button>
					</div>

					{initialSummary.topReferrers.length === 0 ? (
						<p className="py-6 text-center text-xs text-[var(--color-ink-400)]">No referrer data recorded yet.</p>
					) : (
						<div className="mt-3 space-y-3">
							{initialSummary.topReferrers.slice(0, 5).map((ref, idx) => (
								<div key={idx} className="space-y-1">
									<div className="flex justify-between text-xs">
										<span className="font-medium text-[var(--color-ink-800)] truncate max-w-[180px]">{ref.referrer}</span>
										<span className="font-semibold text-[var(--color-ink-900)] tabular-nums">
											{ref.count} ({ref.percentage}%)
										</span>
									</div>
									<div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-ink-100)]">
										<div className="h-full rounded-full bg-[var(--color-ink-700)]" style={{ width: `${ref.percentage}%` }} />
									</div>
								</div>
							))}
						</div>
					)}
				</div>

				{/* Cities Breakdown */}
				<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
					<div className="flex items-center justify-between border-b border-[var(--color-ink-100)] pb-3">
						<div className="flex items-center gap-2">
							<span className="grid size-6 place-items-center rounded-[var(--radius-sm)] bg-[var(--color-accent-100)] text-[var(--color-accent-800)]">
								<MapPin size={13} strokeWidth={2.4} />
							</span>
							<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">City Breakdown</h3>
						</div>
					</div>

					<div className="mt-3 space-y-2.5 text-xs">
						{initialSummary.cities.length === 0 ? <p className="text-[var(--color-ink-500)]">No location data yet for this period.</p> : null}
						{initialSummary.cities.slice(0, 5).map((city, idx) => (
							<div key={idx} className="flex items-center justify-between">
								<span className="font-medium text-[var(--color-ink-800)]">{city.city}</span>
								<span className="font-bold text-[var(--color-ink-900)] tabular-nums">
									{city.percentage}% ({city.count})
								</span>
							</div>
						))}
					</div>
				</div>

				{/* Device & Browser Grid */}
				<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
					<h3 className="border-b border-[var(--color-ink-100)] pb-2.5 text-sm font-semibold text-[var(--color-ink-900)]">Devices & Platforms</h3>

					<div className="mt-3 grid grid-cols-3 gap-2 text-center">
						{initialSummary.devices.map((d) => (
							<div key={d.device} className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface-muted)] p-2">
								<div className="flex justify-center mb-1 text-[var(--color-ink-700)]">
									{d.device === "mobile" ? <Smartphone size={16} /> : d.device === "tablet" ? <Tablet size={16} /> : <Monitor size={16} />}
								</div>
								<p className="text-[10px] font-semibold uppercase text-[var(--color-ink-500)]">{d.device}</p>
								<p className="text-xs font-bold text-[var(--color-ink-900)]">{d.percentage}%</p>
							</div>
						))}
					</div>
				</div>
			</div>
		</div>
	);
}
