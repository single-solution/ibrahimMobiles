import type { ReactNode } from "react";
import { TrendingUp } from "lucide-react";
import { classNames } from "@store/shared";

/* ─────────────────────────── Small shared pieces ─────────────────────────── */

export function DashboardEmptyRow({ text }: { text: string }) {
	return <p className="px-4 py-5 text-center text-[12.5px] text-[var(--color-ink-500)] md:px-5">{text}</p>;
}

export interface HeroStatProps {
	icon: ReactNode;
	label: string;
	value: string;
	changePercent?: number;
}

export function HeroStat({ icon, label, value, changePercent }: HeroStatProps) {
	const isPositive = (changePercent ?? 0) >= 0;
	return (
		<div className="min-w-[8.5rem] rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-3.5 py-2.5">
			<p className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--color-ink-500)]">
				<span className="text-[var(--color-accent-700)]">{icon}</span>
				{label}
			</p>
			<div className="mt-1.5 flex items-baseline gap-2">
				<p className="text-[20px] font-semibold leading-none tracking-tight text-[var(--color-ink-900)]">{value}</p>
				{typeof changePercent === "number" && (
					<span className={classNames("text-[11px] font-semibold", isPositive ? "text-[var(--color-accent-700)]" : "text-danger-500")}>
						{isPositive ? "+" : ""}
						{changePercent}%
					</span>
				)}
			</div>
		</div>
	);
}

export interface MobileStatProps {
	label: string;
	value: string;
	icon: React.ReactNode;
	changePercent?: number;
}

export function MobileStat({ label, value, icon, changePercent }: MobileStatProps) {
	const isPositive = (changePercent ?? 0) >= 0;
	return (
		<div className="bg-[var(--color-surface)] p-3.5 transition-colors hover:bg-[var(--color-canvas-deep)]">
			<div className="flex items-center justify-between gap-2">
				<p className="text-[12px] font-medium text-[var(--color-ink-600)]">{label}</p>
				<span className="text-[var(--color-ink-400)]">{icon}</span>
			</div>
			<div className="mt-2.5">
				<p className="text-[20px] font-semibold leading-none tracking-tight text-[var(--color-ink-900)]">{value}</p>
				{typeof changePercent === "number" && (
					<p className={classNames("mt-2 flex items-center gap-0.5 text-[11px] font-semibold", isPositive ? "text-[var(--color-accent-700)]" : "text-danger-500")}>
						{isPositive ? <TrendingUp size={12} /> : <TrendingUp size={12} className="rotate-180" />}
						{Math.abs(changePercent)}%
					</p>
				)}
			</div>
		</div>
	);
}

export interface SectionHeaderProps {
	eyebrow?: string;
	title?: string;
	subtitle?: string;
	action?: ReactNode;
}

export function SectionHeader({ eyebrow, title, subtitle, action }: SectionHeaderProps) {
	return (
		// Tightened from `mt-8 mb-3` — three sections of headers + 4-up KPI
		// grids was creating ~96px of pure header rhythm, now ~56px.
		<header className="mt-5 mb-2 flex flex-wrap items-end justify-between gap-2 first:mt-0">
			<div>
				{eyebrow && <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-accent-700)]">{eyebrow}</p>}
				{title && <h2 className="mt-0.5 text-[14px] font-semibold tracking-tight text-[var(--color-ink-900)] sm:text-[15px]">{title}</h2>}
				{subtitle && <p className="mt-0.5 text-[11.5px] text-[var(--color-ink-500)]">{subtitle}</p>}
			</div>
			{action}
		</header>
	);
}
