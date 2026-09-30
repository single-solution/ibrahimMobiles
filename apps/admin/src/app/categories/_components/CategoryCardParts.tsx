"use client";

import { Plus } from "lucide-react";

import { LucideIconRenderer } from "@/components/icons/LucideIconRenderer";
import type { AdminCategory } from "@/types/models";

export function CategoryIconBlock({ category }: { category: AdminCategory }) {
	return (
		<span className="grid size-12 shrink-0 place-items-center rounded-md bg-[var(--color-canvas-deep)] text-[var(--color-ink-700)]" aria-hidden>
			<LucideIconRenderer name={category.icon} size={24} strokeWidth={2.2} />
		</span>
	);
}

export function CardBlock({ title, onAdd, addLabel, children }: { title: string; onAdd: () => void; addLabel: string; children: React.ReactNode }) {
	return (
		<section className="rounded-md border border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/30 p-3">
			<header className="mb-2 flex items-center justify-between gap-2">
				<h3 className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">{title}</h3>
				<button
					type="button"
					onClick={onAdd}
					className="inline-flex items-center gap-1 rounded-md border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-2 py-1 text-[11.5px] font-semibold text-[var(--color-ink-700)] hover:bg-[var(--color-canvas-deep)]"
				>
					<Plus size={11} /> {addLabel}
				</button>
			</header>
			{children}
		</section>
	);
}

export function EmptyBlock({ copy }: { copy: string }) {
	return <p className="rounded-md border border-dashed border-[var(--color-ink-200)] bg-[var(--color-surface)] px-3 py-3 text-[12px] italic text-[var(--color-ink-500)]">{copy}</p>;
}

export function CardIconButton({
	label,
	icon,
	onClick,
	disabled,
	tone = "neutral",
}: {
	label: string;
	icon: React.ReactNode;
	onClick: () => void;
	disabled?: boolean;
	tone?: "neutral" | "danger";
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={label}
			title={label}
			disabled={disabled}
			className={
				"rounded p-1.5 transition disabled:opacity-30 " +
				(tone === "danger"
					? "text-[var(--color-ink-500)] hover:bg-[var(--color-danger-100)] hover:text-[var(--color-danger-700)]"
					: "text-[var(--color-ink-500)] hover:bg-[var(--color-canvas-deep)] hover:text-[var(--color-ink-900)]")
			}
		>
			{icon}
		</button>
	);
}
