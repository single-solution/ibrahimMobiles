"use client";

/** Placeholder shown while the customer detail request is in flight. */
export function CustomerDetailSkeleton() {
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="shrink-0 border-b border-[var(--color-ink-100)] bg-[var(--color-surface)] px-3 py-3 md:px-4">
				<div className="flex items-center gap-3">
					<div className="size-10 shrink-0 animate-pulse rounded-full bg-[var(--color-ink-100)]/80" />
					<div className="min-w-0 flex-1 space-y-1.5">
						<div className="h-4 w-40 animate-pulse rounded bg-[var(--color-ink-100)]" />
						<div className="h-2.5 w-28 animate-pulse rounded bg-[var(--color-ink-100)]/70" />
					</div>
				</div>
			</div>
			<div className="flex-1 space-y-3 p-4">
				<div className="grid gap-3 sm:grid-cols-3">
					{Array.from({ length: 3 }).map((_, index) => (
						<div key={index} className="h-20 animate-pulse rounded-[var(--radius-md)] bg-[var(--color-ink-100)]/70" />
					))}
				</div>
				<div className="h-32 animate-pulse rounded-[var(--radius-md)] bg-[var(--color-ink-100)]/70" />
			</div>
		</div>
	);
}
