"use client";

import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { classNames } from "@store/shared";

export function AnalyticsKpiCard({
	label,
	value,
	changePercent,
	subtext,
	icon,
	tone = "default",
}: {
	label: string;
	value: string;
	changePercent?: number;
	subtext?: string;
	icon?: React.ReactNode;
	tone?: "default" | "accent";
}) {
	const isPositive = (changePercent ?? 0) >= 0;
	return (
		<div
			className={classNames(
				"group flex h-full flex-col justify-center rounded-[var(--radius-lg)] border p-3.5 sm:p-4 transition-all shadow-[var(--shadow-sm)]",
				tone === "accent"
					? "border-[var(--color-accent-200)] bg-[var(--color-accent-50)]"
					: "border-[var(--color-ink-200)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-muted)]/50",
			)}
		>
			<div className="flex items-center justify-between gap-1.5">
				<p className="text-[12px] font-medium text-[var(--color-ink-600)] truncate">{label}</p>
				{icon && <span className="text-[var(--color-ink-400)] group-hover:text-[var(--color-ink-600)]">{icon}</span>}
			</div>

			<div className="mt-2 flex items-baseline justify-between gap-1">
				<p className="text-[20px] font-semibold leading-none tracking-tight text-[var(--color-ink-900)] sm:text-[22px]">{value}</p>
				{typeof changePercent === "number" && (
					<p className={classNames("flex items-center text-[10.5px] font-semibold", isPositive ? "text-positive-700" : "text-danger-500")}>
						{isPositive ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
						{Math.abs(changePercent)}%
					</p>
				)}
			</div>
			{subtext && <p className="mt-1 text-[10.5px] text-[var(--color-ink-400)] truncate">{subtext}</p>}
		</div>
	);
}
