"use client";

import { useState } from "react";
import Link from "next/link";
import { History } from "lucide-react";
import { Button } from "@store/ui";
import { classNames, formatStoreDate, formatStoreNumber } from "@store/shared";
import { Card } from "@/components/ui/Card";
import type { LoyaltyHistoryItem, LoyaltyHistoryPage } from "@/lib/core/accountLoyalty";

const KIND_LABELS: Record<LoyaltyHistoryItem["kind"], string> = {
	earn: "Earned",
	redeem: "Redeemed",
	bonus: "Bonus",
	expire: "Expired",
	adjust: "Adjustment",
};

/** Pinned store locale + zone, so SSR and hydration print the same date. */
const DATE_OPTIONS: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };

function formatDelta(delta: number): string {
	if (delta > 0) {
		return `+${formatStoreNumber(delta)}`;
	}
	if (delta < 0) {
		return `−${formatStoreNumber(Math.abs(delta))}`;
	}
	return formatStoreNumber(0);
}

interface LoyaltyHistoryProps {
	initial: LoyaltyHistoryPage;
}

/** Customer points ledger — first page seeded by the server, "Show more" pages via `/api/account/loyalty`. */
export function LoyaltyHistory({ initial }: LoyaltyHistoryProps) {
	const [items, setItems] = useState<LoyaltyHistoryItem[]>(initial.items);
	const [page, setPage] = useState(initial.page);
	const [total, setTotal] = useState(initial.total);
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const hasMore = items.length < total;

	async function loadMore() {
		setIsLoading(true);
		setError(null);
		try {
			const nextPage = page + 1;
			const response = await fetch(`/api/account/loyalty?page=${nextPage}&limit=${initial.limit}`, { cache: "no-store" });
			if (!response.ok) {
				throw new Error(`HTTP ${response.status}`);
			}
			const data = (await response.json()) as LoyaltyHistoryPage;
			setItems((current) => {
				const seen = new Set(current.map((item) => item.id));
				return [...current, ...data.items.filter((item) => !seen.has(item.id))];
			});
			setPage(data.page);
			setTotal(data.total);
		} catch {
			setError("Couldn’t load more history. Please try again.");
		} finally {
			setIsLoading(false);
		}
	}

	return (
		<Card className="overflow-hidden">
			<div className="flex items-center gap-2 border-b border-[var(--color-ink-100)] p-4 md:p-5">
				<History size={14} className="text-[var(--color-ink-500)]" />
				<p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Points history</p>
			</div>
			{items.length === 0 ? (
				<p className="max-w-prose p-4 text-[12.5px] text-[var(--color-ink-500)] md:p-5">No points activity yet — points you earn and redeem will show up here.</p>
			) : (
				<ul className="divide-y divide-[var(--color-ink-100)]">
					{items.map((item) => (
						<li key={item.id} className="flex items-start justify-between gap-3 px-4 py-3 md:px-5">
							<div className="min-w-0">
								<p className="text-[12.5px] font-semibold text-[var(--color-ink-900)]">{KIND_LABELS[item.kind] ?? "Adjustment"}</p>
								{item.reason && <p className="mt-0.5 line-clamp-2 text-[11.5px] text-[var(--color-ink-500)]">{item.reason}</p>}
								<p className="mt-0.5 text-[11px] text-[var(--color-ink-400)]">
									{formatStoreDate(item.occurredAt, DATE_OPTIONS)}
									{item.orderRef && (
										<>
											{" · "}
											<Link href={`/account/orders/${encodeURIComponent(item.orderRef)}`} className="underline-offset-2 hover:underline">
												Order {item.orderRef}
											</Link>
										</>
									)}
								</p>
							</div>
							<span
								className={classNames(
									"shrink-0 text-[13px] font-semibold tabular-nums",
									item.delta > 0 ? "text-[var(--color-success-700)]" : item.delta < 0 ? "text-[var(--color-danger-700)]" : "text-[var(--color-ink-500)]",
								)}
							>
								{formatDelta(item.delta)}
							</span>
						</li>
					))}
				</ul>
			)}
			{(hasMore || error) && (
				<div className="space-y-2 border-t border-[var(--color-ink-100)] p-3 md:p-4">
					{error && (
						<p role="alert" className="text-[12px] text-[var(--color-danger-700)]">
							{error}
						</p>
					)}
					{hasMore && (
						<Button variant="outline" size="sm" className="w-full" onClick={loadMore} isLoading={isLoading}>
							Show more
						</Button>
					)}
				</div>
			)}
		</Card>
	);
}
