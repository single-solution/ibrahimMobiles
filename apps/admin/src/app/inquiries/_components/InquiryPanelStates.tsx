"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@store/ui";
import { classNames } from "@store/shared";

/** Failed-load state with Retry / Back (instead of an endless skeleton). */
export function InquiryPanelLoadError({ message: loadError, onBack, onRetry }: { message: string; onBack: () => void; onRetry: () => void }) {
	return (
		<div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-[var(--color-surface)] p-6 text-center">
			<AlertTriangle size={22} className="text-[var(--color-danger-500)]" />
			<p className="text-sm font-medium text-[var(--color-ink-800)]">Couldn&apos;t load this conversation.</p>
			<p className="max-w-xs text-xs text-[var(--color-ink-500)]">{loadError}</p>
			<div className="flex items-center gap-2">
				<Button type="button" variant="secondary" size="sm" onClick={onBack}>
					Back
				</Button>
				<Button type="button" size="sm" onClick={onRetry}>
					Retry
				</Button>
			</div>
		</div>
	);
}

export function InquiryPanelSkeleton() {
	return (
		<div className="flex min-h-0 flex-1 flex-col bg-[var(--color-surface)]">
			<div className="shrink-0 space-y-2 border-b border-[var(--color-ink-100)] bg-[var(--color-surface)] px-4 py-3">
				<div className="h-4 w-40 animate-pulse rounded bg-[var(--color-ink-100)]" />
				<div className="h-2.5 w-28 animate-pulse rounded bg-[var(--color-ink-100)]/70" />
			</div>
			<div className="flex-1 space-y-4 bg-[var(--color-canvas-deep)] p-4">
				{Array.from({ length: 4 }).map((_, index) => (
					<div key={index} className={classNames("h-16 animate-pulse rounded-2xl bg-[var(--color-surface)] shadow-sm", index % 2 === 0 ? "w-[65%]" : "ml-auto w-[60%]")} />
				))}
			</div>
			<div className="shrink-0 border-t border-[var(--color-ink-100)] p-3">
				<div className="h-11 animate-pulse rounded-full bg-[var(--color-ink-100)]/70" />
			</div>
		</div>
	);
}
