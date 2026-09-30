"use client";

import type { AnalyticsEventItem } from "@/lib/server/analyticsData";
import { Modal } from "@/components/ui/Modal";

export function SessionJourneyModal({
	selectedSession,
	setSelectedSession,
	sessionEvents,
}: {
	selectedSession: AnalyticsEventItem | null;
	setSelectedSession: (session: null) => void;
	sessionEvents: AnalyticsEventItem[];
}) {
	return (
		<Modal isOpen={Boolean(selectedSession)} onClose={() => setSelectedSession(null)} title="Shopper Session Journey Timeline" maxWidth="lg">
			{selectedSession && (
				<div className="space-y-4 text-xs">
					{/* Session Overview Box */}
					<div className="rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface-muted)] p-3">
						<div className="grid grid-cols-2 gap-2">
							<div>
								<span className="text-[10px] text-[var(--color-ink-400)] uppercase font-semibold">Location</span>
								<p className="font-bold text-[var(--color-ink-900)] mt-0.5">{[selectedSession.city || "Unknown", selectedSession.country].filter(Boolean).join(", ")}</p>
							</div>
							<div>
								<span className="text-[10px] text-[var(--color-ink-400)] uppercase font-semibold">Device & Browser</span>
								<p className="font-bold text-[var(--color-ink-900)] mt-0.5 capitalize">
									{selectedSession.device} · {selectedSession.browser} ({selectedSession.os})
								</p>
							</div>
							<div>
								<span className="text-[10px] text-[var(--color-ink-400)] uppercase font-semibold">Referrer Source</span>
								<p className="font-bold text-[var(--color-ink-900)] mt-0.5 truncate">{selectedSession.referrer}</p>
							</div>
							<div>
								<span className="text-[10px] text-[var(--color-ink-400)] uppercase font-semibold">Session ID</span>
								<p className="font-mono text-[10.5px] text-[var(--color-ink-700)] mt-0.5 truncate">{selectedSession.sessionId}</p>
							</div>
						</div>
					</div>

					{/* Multi-Step Journey Timeline */}
					<div>
						<h4 className="font-semibold text-[var(--color-ink-900)] text-xs mb-3">Multi-Step Navigation Path</h4>
						<div className="relative pl-6 space-y-4 border-l-2 border-[var(--color-accent-300)] ml-2">
							{sessionEvents.length > 0 ? (
								sessionEvents.map((step, idx) => (
									<div key={idx} className="relative">
										<div className="absolute -left-[31px] top-1 size-3 rounded-full border-2 border-white bg-[var(--color-accent-600)]" />
										<p className="font-mono font-semibold text-[var(--color-ink-900)]">{step.path}</p>
										<p className="text-[11px] text-[var(--color-ink-500)]">
											{step.title} · {step.timeAgo}
										</p>
									</div>
								))
							) : (
								<div className="relative">
									<div className="absolute -left-[31px] top-1 size-3 rounded-full border-2 border-white bg-[var(--color-accent-600)]" />
									<p className="font-mono font-semibold text-[var(--color-ink-900)]">{selectedSession.path}</p>
									<p className="text-[11px] text-[var(--color-ink-500)]">
										{selectedSession.title} · {selectedSession.timeAgo}
									</p>
								</div>
							)}
						</div>
					</div>
				</div>
			)}
		</Modal>
	);
}
