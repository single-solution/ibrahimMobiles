"use client";

import { useState } from "react";
import { classNames } from "@store/shared";

import { useUrlParams } from "@/lib/url/useUrlParams";
import { REPORT_PRESET_LABELS, REPORT_PRESETS, type ReportPreset } from "@/lib/reports/reportMath";

/** Preset chips + custom store-calendar date range, URL-synced (`preset` or `from`/`to`). */
export function ReportRangePicker({ preset, from, to }: { preset: ReportPreset | null; from: string; to: string }) {
	const { replace, isPending } = useUrlParams();
	const [customFrom, setCustomFrom] = useState(from);
	const [customTo, setCustomTo] = useState(to);

	return (
		<div className={classNames("flex flex-wrap items-end gap-2", isPending && "opacity-70")}>
			<div className="flex flex-wrap gap-1" role="group" aria-label="Report period">
				{REPORT_PRESETS.map((id) => (
					<button
						key={id}
						type="button"
						aria-pressed={preset === id}
						onClick={() => replace({ preset: id, from: null, to: null })}
						className={classNames(
							"rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
							preset === id
								? "bg-[var(--color-accent-100)] text-[var(--color-accent-800)]"
								: "border border-[var(--color-ink-200)] bg-[var(--color-surface)] text-[var(--color-ink-600)] hover:bg-[var(--color-canvas-deep)]",
						)}
					>
						{REPORT_PRESET_LABELS[id]}
					</button>
				))}
			</div>
			<form
				className="flex items-end gap-1.5"
				onSubmit={(event) => {
					event.preventDefault();
					replace({ preset: null, from: customFrom || null, to: customTo || null });
				}}
			>
				<label className="flex flex-col gap-0.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">
					From
					<input
						type="date"
						value={customFrom}
						onChange={(event) => setCustomFrom(event.target.value)}
						className="h-8 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-2 text-[12px] font-normal normal-case tracking-normal text-[var(--color-ink-900)]"
					/>
				</label>
				<label className="flex flex-col gap-0.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">
					To
					<input
						type="date"
						value={customTo}
						onChange={(event) => setCustomTo(event.target.value)}
						className="h-8 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-2 text-[12px] font-normal normal-case tracking-normal text-[var(--color-ink-900)]"
					/>
				</label>
				<button type="submit" className="h-8 rounded-[var(--radius-md)] bg-[var(--color-ink-900)] px-3 text-[11.5px] font-semibold text-white hover:bg-[var(--color-ink-800)]">
					Apply
				</button>
			</form>
		</div>
	);
}
