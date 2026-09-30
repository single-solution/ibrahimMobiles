"use client";

import { Search } from "lucide-react";
import { formatStoreNumber } from "@store/shared";
import type { AnalyticsSummary } from "@/lib/server/analyticsData";
import { Modal } from "@/components/ui/Modal";

export function PagesModal({
	isPagesModalOpen,
	setIsPagesModalOpen,
	pageSearchQuery,
	setPageSearchQuery,
	filteredPages,
}: {
	isPagesModalOpen: boolean;
	setIsPagesModalOpen: (open: boolean) => void;
	pageSearchQuery: string;
	setPageSearchQuery: (query: string) => void;
	filteredPages: AnalyticsSummary["topPages"];
}) {
	return (
		<Modal isOpen={isPagesModalOpen} onClose={() => setIsPagesModalOpen(false)} title="All Storefront Landing Pages" maxWidth="3xl">
			<div className="space-y-3">
				<div className="relative">
					<Search size={14} className="absolute left-3 top-2.5 text-[var(--color-ink-400)]" />
					<input
						type="text"
						placeholder="Search by path or title..."
						value={pageSearchQuery}
						onChange={(e) => setPageSearchQuery(e.target.value)}
						className="w-full rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--color-ink-900)] outline-hidden focus:border-[var(--color-accent-500)]"
					/>
				</div>

				<div className="max-h-[60vh] overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-ink-100)]">
					<table className="w-full text-left text-xs">
						<thead>
							<tr className="border-b border-[var(--color-ink-100)] bg-[var(--color-surface-muted)] text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-ink-500)] sticky top-0">
								<th className="px-3 py-2">Page Title & Path</th>
								<th className="px-3 py-2 text-right">Views</th>
								<th className="px-3 py-2 text-right">Avg Duration</th>
								<th className="px-3 py-2 text-right">Bounce Rate</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-[var(--color-ink-100)]">
							{filteredPages.map((page, idx) => (
								<tr key={idx} className="hover:bg-[var(--color-surface-muted)]/50">
									<td className="px-3 py-2">
										<p className="font-semibold text-[var(--color-ink-900)]">{page.title || page.path}</p>
										<p className="font-mono text-[11px] text-[var(--color-ink-500)]">{page.path}</p>
									</td>
									<td className="px-3 py-2 text-right font-bold tabular-nums">{formatStoreNumber(page.views)}</td>
									<td className="px-3 py-2 text-right tabular-nums">{page.avgDuration}s</td>
									<td className="px-3 py-2 text-right tabular-nums">{page.bounceRate}%</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</div>
		</Modal>
	);
}

export function SearchesModal({
	initialSummary,
	isSearchesModalOpen,
	setIsSearchesModalOpen,
}: {
	initialSummary: AnalyticsSummary;
	isSearchesModalOpen: boolean;
	setIsSearchesModalOpen: (open: boolean) => void;
}) {
	return (
		<Modal isOpen={isSearchesModalOpen} onClose={() => setIsSearchesModalOpen(false)} title="All Customer Search Queries" maxWidth="lg">
			<div className="space-y-3 max-h-[60vh] overflow-y-auto">
				{initialSummary.topSearches.map((s, idx) => (
					<div key={idx} className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] p-3 flex items-center justify-between">
						<div>
							<p className="font-semibold text-sm text-[var(--color-ink-900)] capitalize">&ldquo;{s.query}&rdquo;</p>
							<p className="text-[11px] text-[var(--color-ink-500)]">Last searched {s.lastSearched}</p>
						</div>
						<div className="text-right">
							<span className="font-bold text-sm text-[var(--color-ink-900)] tabular-nums">{s.count} times</span>
							<p className="text-[10.5px]">
								{s.hasResults ? <span className="text-positive-700 font-semibold">In Catalog</span> : <span className="text-caution-700 font-semibold">0 In Stock</span>}
							</p>
						</div>
					</div>
				))}
			</div>
		</Modal>
	);
}

export function ReferrersModal({
	initialSummary,
	isReferrersModalOpen,
	setIsReferrersModalOpen,
}: {
	initialSummary: AnalyticsSummary;
	isReferrersModalOpen: boolean;
	setIsReferrersModalOpen: (open: boolean) => void;
}) {
	return (
		<Modal isOpen={isReferrersModalOpen} onClose={() => setIsReferrersModalOpen(false)} title="Acquisition Channels & Traffic Sources" maxWidth="lg">
			<div className="space-y-3 max-h-[60vh] overflow-y-auto">
				{initialSummary.topReferrers.map((ref, idx) => (
					<div key={idx} className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] p-3 space-y-1.5">
						<div className="flex justify-between text-xs font-semibold">
							<span className="text-[var(--color-ink-900)]">{ref.referrer}</span>
							<span className="text-[var(--color-accent-800)]">
								{ref.count} hits ({ref.percentage}%)
							</span>
						</div>
						<div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-ink-100)]">
							<div className="h-full rounded-full bg-[var(--color-accent-500)]" style={{ width: `${ref.percentage}%` }} />
						</div>
					</div>
				))}
			</div>
		</Modal>
	);
}
