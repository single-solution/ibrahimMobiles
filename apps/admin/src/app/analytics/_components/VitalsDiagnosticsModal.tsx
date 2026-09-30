"use client";

import type { SpeedInsightsSummary } from "@/lib/server/analyticsData";
import { Modal } from "@/components/ui/Modal";
import { StatusPill } from "@/components/shared/StatusPill";

export function VitalsDiagnosticsModal({
	initialSpeed,
	isVitalsModalOpen,
	setIsVitalsModalOpen,
	setSelectedMetric,
}: {
	initialSpeed: SpeedInsightsSummary;
	isVitalsModalOpen: boolean;
	setIsVitalsModalOpen: (open: boolean) => void;
	setSelectedMetric: (metric: null) => void;
}) {
	return (
		<Modal
			isOpen={isVitalsModalOpen}
			onClose={() => {
				setIsVitalsModalOpen(false);
				setSelectedMetric(null);
			}}
			title="Core Web Vitals Speed Diagnostics"
			maxWidth="2xl"
		>
			<div className="space-y-4">
				<div className="rounded-[var(--radius-md)] border border-[var(--color-accent-200)] bg-[var(--color-accent-50)] p-3 text-xs text-[var(--color-accent-900)]">
					<p className="font-semibold">Google 75th Percentile Evaluation Standard</p>
					<p className="mt-0.5 text-[11.5px] opacity-90">Google determines search rankings and speed insights based on 75% of real-world shopper visits.</p>
				</div>

				<div className="space-y-3">
					{Object.values(initialSpeed.metrics).map((m) => (
						<div key={m.metric} className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] p-3 space-y-2">
							<div className="flex items-center justify-between">
								<div className="flex items-center gap-2">
									<span className="font-bold text-sm text-[var(--color-ink-900)]">{m.metric}</span>
									<span className="text-xs text-[var(--color-ink-500)]">
										p75:{" "}
										<strong className="text-[var(--color-ink-900)]">
											{m.metric === "CLS" ? m.p75.toFixed(2) : m.p75 >= 1000 ? (m.p75 / 1000).toFixed(2) + "s" : m.p75 + "ms"}
										</strong>
									</span>
								</div>
								<StatusPill tone={m.rating === "good" ? "success" : m.rating === "needs-improvement" ? "warn" : "danger"}>{m.rating}</StatusPill>
							</div>

							<p className="text-xs text-[var(--color-ink-600)]">{m.description}</p>

							{/* Distribution Bar */}
							<div className="space-y-1">
								<div className="flex justify-between text-[10.5px] text-[var(--color-ink-500)]">
									<span>Good ({m.goodPercent}%)</span>
									<span>Needs Improvement ({m.needsImprovementPercent}%)</span>
									<span>Poor ({m.poorPercent}%)</span>
								</div>
								<div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--color-ink-100)]">
									<div className="bg-positive-500 h-full" style={{ width: `${m.goodPercent}%` }} />
									<div className="bg-caution-500 h-full" style={{ width: `${m.needsImprovementPercent}%` }} />
									<div className="bg-danger-500 h-full" style={{ width: `${m.poorPercent}%` }} />
								</div>
							</div>

							<div className="rounded bg-[var(--color-surface-muted)] p-2 text-[11px] text-[var(--color-ink-700)]">
								💡 <strong>Recommended Action:</strong> {m.recommendation}
							</div>
						</div>
					))}
				</div>
			</div>
		</Modal>
	);
}
