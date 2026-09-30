"use client";

import { classNames } from "@store/shared";
import { STATUS_LABELS } from "./ordersCatalogConstants";

function getTerminalStepClassName(isActive: boolean) {
	const base = "rounded-[var(--radius-sm)] border px-2 py-1 text-[10px] font-semibold transition-colors";
	const stateClass = isActive
		? "border-[var(--color-danger-500)] bg-[var(--color-danger-50)] text-[var(--color-danger-700)]"
		: "border-[var(--color-ink-200)] bg-transparent text-[var(--color-ink-600)] hover:bg-[var(--color-ink-50)]";
	return classNames(base, stateClass);
}

function getStepClassName(isActive: boolean, isPast: boolean, isClickable: boolean) {
	const base = "relative z-10 flex h-7 items-center justify-center whitespace-nowrap rounded-full px-3 text-[11px] font-semibold transition-all";
	const stateClass = isActive
		? "bg-[var(--color-accent-500)] text-[var(--color-ink-900)] shadow-sm ring-4 ring-[var(--color-surface)]"
		: isPast
			? "bg-[var(--color-accent-100)] text-[var(--color-accent-800)] ring-4 ring-[var(--color-surface)]"
			: "bg-[var(--color-ink-100)] text-[var(--color-ink-500)] ring-4 ring-[var(--color-surface)]";
	const hoverClass = isClickable && !isActive ? "hover:scale-105 cursor-pointer" : "";
	return classNames(base, stateClass, hoverClass);
}

export function OrderStatusStepper({ status, onChange, disabled }: { status: string; onChange: (s: string) => void; disabled: boolean }) {
	// COD orders waiting for staff confirmation show that step instead of "Awaiting payment".
	const HAPPY_PATH = [status === "awaiting-confirmation" ? "awaiting-confirmation" : "pending-payment", "confirmed", "packed", "dispatched", "delivered"];
	const TERMINAL_STATES = ["cancelled", "refunded", "returned"];
	const currentIndex = HAPPY_PATH.indexOf(status);

	return (
		<div className="space-y-4">
			<div className="flex w-full items-center overflow-x-auto pb-2">
				{HAPPY_PATH.map((step, index) => {
					const isActive = status === step;
					const isPast = currentIndex > index && !TERMINAL_STATES.includes(status);
					const isClickable = !disabled && (index === currentIndex || index === currentIndex + 1 || (index === currentIndex - 1 && currentIndex < 3));

					return (
						<div key={step} className="flex flex-1 items-center last:flex-none">
							<button type="button" disabled={!isClickable} onClick={() => onChange(step)} className={getStepClassName(isActive, isPast, isClickable)}>
								{index === currentIndex + 1 && !TERMINAL_STATES.includes(status) && (
									<span className="absolute -right-0.5 -top-0.5 flex size-2.5">
										<span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--color-accent-500)] opacity-75"></span>
										<span className="relative inline-flex size-2.5 rounded-full border border-white bg-[var(--color-accent-700)]"></span>
									</span>
								)}
								{STATUS_LABELS[step]}
							</button>
							{index < HAPPY_PATH.length - 1 && (
								<div className={classNames("h-0.5 flex-1 min-w-[20px] -mx-1", isPast ? "bg-[var(--color-accent-500)]" : "bg-[var(--color-ink-100)]")} />
							)}
						</div>
					);
				})}
			</div>
			<div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-ink-100)] pt-3">
				<span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Other actions:</span>
				{TERMINAL_STATES.map((step) => (
					<button key={step} type="button" disabled={disabled} onClick={() => onChange(step)} className={getTerminalStepClassName(status === step)}>
						{STATUS_LABELS[step]}
					</button>
				))}
			</div>
		</div>
	);
}
