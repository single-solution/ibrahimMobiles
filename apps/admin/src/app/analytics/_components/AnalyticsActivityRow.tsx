"use client";

import { AlertTriangle, Radio } from "lucide-react";
import type { AnalyticsEventItem, AnalyticsSummary } from "@/lib/server/analyticsData";
import { StatusPill } from "@/components/shared/StatusPill";

export function AnalyticsActivityRow({ initialSummary, onSelectSession }: { initialSummary: AnalyticsSummary; onSelectSession: (event: AnalyticsEventItem) => void }) {
	return (
		<div className="grid items-start gap-4 lg:grid-cols-3">
			{/* Live Activity Stream (2 cols) */}
			<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)] lg:col-span-2">
				<div className="flex items-center justify-between border-b border-[var(--color-ink-100)] px-4 py-3">
					<div>
						<div className="flex items-center gap-2">
							<span className="grid size-6 place-items-center rounded-[var(--radius-sm)] bg-positive-100 text-positive-800">
								<Radio size={13} strokeWidth={2.4} />
							</span>
							<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">Live Shopper Interaction Stream</h3>
						</div>
						<p className="text-[11px] text-[var(--color-ink-500)]">Click any session row to inspect the visitor&apos;s full journey timeline.</p>
					</div>
					<span className="text-xs text-[var(--color-ink-400)]">Live Feed</span>
				</div>

				<div className="overflow-x-auto">
					<table className="w-full text-left text-xs">
						<thead>
							<tr className="border-b border-[var(--color-ink-100)] bg-[var(--color-surface-muted)] text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-ink-500)]">
								<th className="px-4 py-2">Time</th>
								<th className="px-3 py-2">Event</th>
								<th className="px-3 py-2">Target Path</th>
								<th className="px-3 py-2">City & Device</th>
								<th className="px-4 py-2 text-right">Inspect</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-[var(--color-ink-100)]">
							{initialSummary.recentEvents.slice(0, 8).map((evt) => (
								<tr key={evt.id} onClick={() => onSelectSession(evt)} className="cursor-pointer transition-colors hover:bg-[var(--color-surface-muted)]/60">
									<td className="px-4 py-2 text-[11px] text-[var(--color-ink-500)] tabular-nums">{evt.timeAgo}</td>
									<td className="px-3 py-2">
										<StatusPill tone={evt.eventType === "page_view" ? "info" : evt.eventType === "web_vital" ? "accent" : evt.eventType === "error_404" ? "danger" : "neutral"}>
											{evt.eventType === "page_view"
												? "Pageview"
												: evt.eventType === "web_vital"
													? `${evt.vitalMetric}`
													: evt.eventType === "error_404"
														? "404 Error"
														: evt.eventType}
										</StatusPill>
									</td>
									<td className="px-3 py-2">
										<span className="font-mono text-[11px] text-[var(--color-ink-800)] truncate block max-w-[200px] sm:max-w-xs">{evt.path}</span>
									</td>
									<td className="px-3 py-2 text-[11px] text-[var(--color-ink-600)]">
										{evt.city || "Unknown"} · {evt.device}
									</td>
									<td className="px-4 py-2 text-right text-[var(--color-accent-800)] font-semibold">→</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</div>

			{/* Broken Links & 404 Telemetry (1 col) */}
			<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
				<div className="flex items-center gap-2 border-b border-[var(--color-ink-100)] pb-3">
					<span className="grid size-6 place-items-center rounded-[var(--radius-sm)] bg-danger-100 text-danger-800">
						<AlertTriangle size={13} strokeWidth={2.4} />
					</span>
					<div>
						<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">Broken Links (404s)</h3>
						<p className="text-[11px] text-[var(--color-ink-500)]">URLs that returned 404 error pages.</p>
					</div>
				</div>

				<div className="mt-3 divide-y divide-[var(--color-ink-50)] text-xs">
					{initialSummary.brokenLinks.length === 0 ? <p className="py-2 text-[var(--color-ink-500)]">No data yet for this period.</p> : null}
					{initialSummary.brokenLinks.map((b, idx) => (
						<div key={idx} className="py-2">
							<p className="font-mono font-semibold text-danger-700 truncate">{b.path}</p>
							<div className="flex justify-between text-[11px] text-[var(--color-ink-500)] mt-0.5">
								<span>Ref: {b.referrer}</span>
								<span className="font-bold text-[var(--color-ink-800)]">
									{b.hits} hits ({b.lastSeen})
								</span>
							</div>
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
