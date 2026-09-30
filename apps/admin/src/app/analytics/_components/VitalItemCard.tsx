"use client";

import type { WebVitalMetricSummary } from "@/lib/server/analyticsData";
import { StatusPill } from "@/components/shared/StatusPill";

export function VitalItemCard({ metric, name, summary, onInspect }: { metric: string; name: string; summary: WebVitalMetricSummary; onInspect: () => void }) {
	const isGood = summary.rating === "good";
	const isWarn = summary.rating === "needs-improvement";

	return (
		<div onClick={onInspect} className="group flex flex-col justify-between p-3.5 sm:p-4 transition-colors hover:bg-[var(--color-surface-muted)]/50 cursor-pointer">
			<div>
				<div className="flex items-center justify-between">
					<span className="font-bold text-sm text-[var(--color-ink-900)]">{metric}</span>
					<StatusPill tone={isGood ? "success" : isWarn ? "warn" : "danger"}>{summary.rating}</StatusPill>
				</div>
				<p className="text-[11px] text-[var(--color-ink-500)] mt-0.5 truncate" title={name}>
					{name}
				</p>

				<div className="mt-2.5 flex items-baseline gap-1">
					<span className="text-[20px] font-bold text-[var(--color-ink-900)]">
						{metric === "CLS" ? summary.p75.toFixed(2) : summary.p75 >= 1000 ? (summary.p75 / 1000).toFixed(2) : summary.p75}
					</span>
					<span className="text-[11px] font-semibold text-[var(--color-ink-400)]">{metric === "CLS" ? "" : summary.p75 >= 1000 ? "s" : "ms"} (p75)</span>
				</div>
			</div>

			<div className="mt-2.5 flex items-center justify-between border-t border-[var(--color-ink-100)] pt-2 text-[10.5px] text-[var(--color-ink-400)] group-hover:text-[var(--color-accent-800)]">
				<span>Target: {summary.targetThreshold.split("·")[0]}</span>
				<span>Inspect →</span>
			</div>
		</div>
	);
}
