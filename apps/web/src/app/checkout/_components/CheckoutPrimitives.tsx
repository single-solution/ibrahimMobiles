"use client";

/** Shared checkout building blocks — fields, panel headers, choice tiles, summary rows. */

import { classNames } from "@store/shared";
import { Input } from "@/components/ui/Input";

export function CheckoutErrorMessage({ message }: { message: string }) {
	return (
		<p className="rounded-[var(--radius-md)] border border-[var(--color-danger-200)] bg-[var(--color-danger-50)] px-3 py-2 text-[12.5px] text-[var(--color-danger-700)]">
			{message}
		</p>
	);
}

export interface FieldProps {
	label: string;
	value: string;
	onChange: (value: string) => void;
	onBlur?: () => void;
	icon?: React.ReactNode;
	autoComplete?: string;
	inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
	placeholder?: string;
	isReadOnly?: boolean;
	isRequired?: boolean;
	minLength?: number;
	maxLength?: number;
	inputRef?: React.Ref<HTMLInputElement>;
	isLoading?: boolean;
	disabled?: boolean;
	/** Validation message (A20) — sets `aria-invalid` / `aria-describedby` on the input. */
	error?: string | null;
}

export function Field({
	label,
	value,
	onChange,
	onBlur,
	icon,
	autoComplete,
	inputMode,
	placeholder,
	isReadOnly,
	isRequired,
	minLength,
	maxLength,
	inputRef,
	isLoading,
	disabled,
	error,
}: FieldProps) {
	return (
		<Input
			ref={inputRef}
			label={label}
			value={value}
			onChange={(e) => onChange(e.target.value)}
			onBlur={onBlur}
			icon={icon}
			autoComplete={autoComplete}
			inputMode={inputMode}
			placeholder={placeholder}
			readOnly={isReadOnly}
			required={isRequired}
			minLength={minLength}
			maxLength={maxLength}
			isLoading={isLoading}
			disabled={disabled}
			error={error}
		/>
	);
}

export interface PanelHeaderProps {
	icon: React.ReactNode;
	eyebrow: string;
	title: string;
}

export function PanelHeader({ icon, eyebrow, title }: PanelHeaderProps) {
	return (
		<div className="flex items-start justify-between gap-3">
			<div className="min-w-0">
				<p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--color-accent-700)]">
					<span className="grid size-5 place-items-center rounded-full bg-[var(--color-accent-100)] text-[var(--color-accent-700)]">{icon}</span>
					{eyebrow}
				</p>
				<h2 className="mt-1.5 text-[15px] font-semibold text-[var(--color-ink-900)] md:text-base">{title}</h2>
			</div>
		</div>
	);
}

export interface ChoiceTileProps {
	icon: React.ReactNode;
	title: string;
	subtitle: string;
	tag?: string;
	tagTone?: "default" | "success";
	isSelected: boolean;
	onSelect: () => void;
	disabled?: boolean;
}

export function ChoiceTile({ icon, title, subtitle, tag, tagTone = "default", isSelected, onSelect, disabled }: ChoiceTileProps) {
	return (
		<button
			type="button"
			onClick={onSelect}
			aria-pressed={isSelected}
			disabled={disabled}
			className={classNames(
				"tap flex h-full w-full items-start gap-3 rounded-[var(--radius-lg)] border p-3 text-left transition-colors",
				disabled && "opacity-50 cursor-not-allowed",
				isSelected ? "border-[var(--color-accent-500)] bg-[var(--color-accent-50)]" : "border-[var(--color-ink-100)] bg-[var(--color-canvas)] hover:border-[var(--color-ink-200)]",
			)}
		>
			<span
				className={classNames(
					"mt-0.5 grid size-8 shrink-0 place-items-center rounded-[var(--radius-md)]",
					isSelected ? "bg-[var(--color-accent-500)] text-[var(--color-ink-900)]" : "bg-[var(--color-canvas-deep)] text-[var(--color-ink-700)]",
				)}
			>
				{icon}
			</span>
			<div className="min-w-0 flex-1">
				<div className="flex items-center justify-between gap-2">
					<p className="text-[13.5px] font-semibold text-[var(--color-ink-900)]">{title}</p>
					{tag && (
						<span
							className={classNames(
								"rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
								tagTone === "success" ? "bg-[var(--color-success-50)] text-[var(--color-success-800)]" : "bg-[var(--color-ink-100)] text-[var(--color-ink-700)]",
							)}
						>
							{tag}
						</span>
					)}
				</div>
				<p className="mt-0.5 text-[12.5px] leading-snug text-[var(--color-ink-600)]">{subtitle}</p>
			</div>
		</button>
	);
}

export interface SummaryRowProps {
	label: string;
	value: string;
	tone?: "default" | "success";
}

export function SummaryRow({ label, value, tone = "default" }: SummaryRowProps) {
	return (
		<div className="flex items-center justify-between text-[13px]">
			<span className="text-[var(--color-ink-600)]">{label}</span>
			<span className={classNames("font-medium", tone === "success" ? "text-[var(--color-success-700)]" : "text-[var(--color-ink-900)]")}>{value}</span>
		</div>
	);
}
