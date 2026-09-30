import { Skeleton } from "@/components/ui/Skeleton";
import { DESKTOP_KPI_GRID, DESKTOP_RECENT_INQUIRIES_COUNT, INQUIRY_FALLBACK_COUNT, KPI_FALLBACK_COUNT } from "@/app/_components/dashboard/dashboardHelpers";

/* ─────────────────────────── Skeleton fallbacks ─────────────────────────── */

export function MobileHubFallback() {
	return (
		<div className="app-section">
			<div className="app-section-eyebrow">
				<span>Jump to</span>
			</div>
			<div className="space-y-3">
				{Array.from({ length: 3 }).map((_, groupIndex) => (
					<div key={groupIndex}>
						<Skeleton shape="text" className="mb-1.5 ml-1 h-2.5 w-16" />
						<div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)]">
							{Array.from({ length: 3 }).map((_, rowIndex, rowArr) => (
								<div key={rowIndex} className={`flex h-12 items-center gap-3 px-3${rowIndex < rowArr.length - 1 ? " border-b border-[var(--color-ink-100)]" : ""}`}>
									<Skeleton className="size-8 shrink-0 rounded-[var(--radius-md)]" />
									<Skeleton shape="text" className="h-3 w-24 flex-1" />
									<Skeleton shape="text" className="h-3 w-10" />
								</div>
							))}
						</div>
					</div>
				))}
			</div>
		</div>
	);
}

export function MobileKpiGridFallback() {
	return (
		<div className="grid grid-cols-2 gap-2">
			{Array.from({ length: KPI_FALLBACK_COUNT }).map((_, index) => (
				<div key={index} className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-3">
					<div className="flex items-center justify-between gap-2">
						<Skeleton shape="text" className="h-3 w-16" />
						<Skeleton className="size-6" />
					</div>
					<Skeleton shape="text" className="mt-2 h-5 w-24" />
					<Skeleton shape="text" className="mt-1 h-3 w-12" />
				</div>
			))}
		</div>
	);
}

export function MobileInquiriesFallback() {
	return (
		<ul className="app-list">
			{Array.from({ length: INQUIRY_FALLBACK_COUNT }).map((_, index) => (
				<li key={index} className="app-list-row">
					<Skeleton shape="circle" className="size-8 shrink-0" />
					<div className="min-w-0 flex-1 space-y-1.5">
						<div className="flex items-center gap-1.5">
							<Skeleton shape="text" className="h-3 w-24" />
							<Skeleton shape="pill" className="h-3.5 w-12" />
						</div>
						<Skeleton shape="text" className="h-3 w-32" />
					</div>
					<div className="space-y-1 text-right">
						<Skeleton shape="text" className="h-3 w-16" />
						<Skeleton shape="text" className="h-2.5 w-10" />
					</div>
				</li>
			))}
		</ul>
	);
}

export function DesktopKpiGridFallback() {
	return (
		<div className={DESKTOP_KPI_GRID}>
			{Array.from({ length: KPI_FALLBACK_COUNT }).map((_, index) => (
				<div
					key={index}
					// Match the compact KpiCard shape: eyebrow + icon, then a value
					// row with inline change. No trailing footer so the skeleton's
					// height matches the final card and there's no layout shift.
					className="rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-3 py-2.5 sm:px-3.5 sm:py-3"
				>
					<div className="flex items-center justify-between gap-2">
						<Skeleton shape="text" className="h-3 w-20" />
						<Skeleton className="size-6" />
					</div>
					<div className="mt-2 flex items-center justify-between gap-2">
						<Skeleton shape="text" className="h-4 w-20" />
						<Skeleton shape="text" className="h-3 w-10" />
					</div>
				</div>
			))}
		</div>
	);
}

export function DesktopPerformanceFallback() {
	return <DesktopKpiGridFallback />;
}

export function DesktopHeroFallback() {
	return <div className="min-h-[7.5rem] rounded-[var(--radius-xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]" />;
}

export function RevenueTrendFallback() {
	return (
		<div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
			<div className="flex items-end justify-between gap-3 px-4 pt-4 md:px-5">
				<div className="space-y-2">
					<Skeleton shape="text" className="h-3 w-24" />
					<Skeleton shape="text" className="h-6 w-28" />
					<Skeleton shape="text" className="h-2.5 w-20" />
				</div>
				<div className="space-y-2 text-right">
					<Skeleton shape="text" className="ml-auto h-2.5 w-14" />
					<Skeleton shape="text" className="ml-auto h-3 w-16" />
				</div>
			</div>
			<div className="mt-3 px-4 pb-4 md:px-5">
				<Skeleton className="h-24 w-full rounded-[var(--radius-md)]" />
			</div>
		</div>
	);
}

export function DesktopRecentRowsFallback({ rows }: { rows: number }) {
	return (
		<ul className="divide-y divide-[var(--color-ink-100)]">
			{Array.from({ length: rows }).map((_, index) => (
				<li key={index} className="flex items-center gap-3 px-4 py-3 md:px-5">
					<Skeleton className="size-7 shrink-0 rounded-[var(--radius-md)]" />
					<div className="min-w-0 flex-1 space-y-1.5">
						<Skeleton shape="text" className="h-3 w-24" />
						<Skeleton shape="text" className="h-2.5 w-32" />
					</div>
					<Skeleton shape="text" className="h-3 w-12" />
				</li>
			))}
		</ul>
	);
}

export function ShopHealthFallback() {
	return (
		<div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
			<div className="border-b border-[var(--color-ink-100)] px-4 py-2.5 md:px-5 bg-[var(--color-canvas-deep)]">
				<Skeleton shape="text" className="h-4 w-28" />
			</div>
			<div className="divide-y divide-[var(--color-ink-100)]">
				{Array.from({ length: 3 }).map((_, index) => (
					<ShopHealthRowSkeleton key={index} />
				))}
			</div>
		</div>
	);
}

function ShopHealthRowSkeleton() {
	return (
		<div className="flex items-center gap-3 px-4 py-3 md:px-5">
			<Skeleton className="size-6 shrink-0" />
			<div className="flex-1 space-y-1.5">
				<Skeleton shape="text" className="h-3 w-48" />
				<Skeleton shape="text" className="h-2.5 w-64" />
			</div>
		</div>
	);
}

export function PeriodSelectorFallback() {
	return (
		<div className="flex gap-2">
			<Skeleton shape="text" className="h-8 w-48" />
			<Skeleton shape="text" className="h-8 w-36" />
		</div>
	);
}

export function DesktopRecentInquiriesFallback() {
	return (
		<>
			<div className="flex items-center justify-between gap-2 border-b border-[var(--color-ink-100)] px-4 py-2.5 md:px-5 bg-[var(--color-canvas-deep)]">
				<Skeleton shape="text" className="h-3.5 w-24" />
				<Skeleton shape="text" className="h-3 w-12" />
			</div>
			<ul className="divide-y divide-[var(--color-ink-100)]">
				{Array.from({ length: DESKTOP_RECENT_INQUIRIES_COUNT }).map((_, index) => (
					<li key={index} className="flex items-center gap-3 px-4 py-3 md:px-5">
						<Skeleton shape="circle" className="size-6 shrink-0" />
						<div className="min-w-0 flex-1 space-y-1.5">
							<Skeleton shape="text" className="h-3 w-20" />
							<Skeleton shape="text" className="h-2.5 w-28" />
						</div>
						<Skeleton shape="text" className="h-2.5 w-8" />
					</li>
				))}
			</ul>
		</>
	);
}
