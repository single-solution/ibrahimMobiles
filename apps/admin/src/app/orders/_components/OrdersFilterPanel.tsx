"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { classNames, getPaymentMethodLabel } from "@store/shared";

import type { UrlParamPatch } from "@/lib/url/useUrlParams";

import { SEARCH_DEBOUNCE_MS, STATUS_LABELS, STATUS_OPTIONS } from "./ordersCatalogConstants";

/** Offline methods offered at checkout (legacy `card` orders still match via the URL). */
const PAYMENT_FILTER_OPTIONS = ["bank-transfer", "cod"] as const;
const DELIVERY_FILTER_OPTIONS = [
	{ value: "courier", label: "Courier" },
	{ value: "pickup", label: "Store pickup" },
] as const;

export interface OrdersFilterValues {
	statuses: string[];
	payment: string;
	delivery: string;
	city: string;
	from: string;
	to: string;
}

const fieldClass =
	"h-8 w-full rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-2 text-[12px] text-[var(--color-ink-900)] focus:border-[var(--color-accent-700)] focus:outline-none";
const labelClass = "text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]";

/**
 * Server-side order filters, URL-synced: date range (store calendar days),
 * payment, delivery, city and a multi-select status. Every change patches the
 * URL, which re-seeds the list from the server (same builder as the API).
 */
export function OrdersFilterPanel({ values, onChange }: { values: OrdersFilterValues; onChange: (patch: UrlParamPatch) => void }) {
	const [cityInput, setCityInput] = useState(values.city);

	useEffect(() => {
		if (cityInput.trim() === values.city) {
			return;
		}
		const id = setTimeout(() => onChange({ city: cityInput.trim() || null }), SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(id);
	}, [cityInput, values.city, onChange]);

	function toggleStatus(status: string) {
		const next = values.statuses.includes(status) ? values.statuses.filter((entry) => entry !== status) : [...values.statuses, status];
		onChange({ status: next.length > 0 ? next.join(",") : null });
	}

	const hasAny = values.statuses.length > 0 || values.payment || values.delivery || values.city || values.from || values.to;

	return (
		<div className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-2.5">
			<div className="grid grid-cols-2 gap-2">
				<label className="flex flex-col gap-0.5">
					<span className={labelClass}>From</span>
					<input type="date" className={fieldClass} value={values.from} max={values.to || undefined} onChange={(event) => onChange({ from: event.target.value || null })} />
				</label>
				<label className="flex flex-col gap-0.5">
					<span className={labelClass}>To</span>
					<input type="date" className={fieldClass} value={values.to} min={values.from || undefined} onChange={(event) => onChange({ to: event.target.value || null })} />
				</label>
				<label className="flex flex-col gap-0.5">
					<span className={labelClass}>Payment</span>
					<select className={fieldClass} value={values.payment} onChange={(event) => onChange({ payment: event.target.value || null })}>
						<option value="">Any</option>
						{PAYMENT_FILTER_OPTIONS.map((method) => (
							<option key={method} value={method}>
								{getPaymentMethodLabel(method)}
							</option>
						))}
					</select>
				</label>
				<label className="flex flex-col gap-0.5">
					<span className={labelClass}>Delivery</span>
					<select className={fieldClass} value={values.delivery} onChange={(event) => onChange({ delivery: event.target.value || null })}>
						<option value="">Any</option>
						{DELIVERY_FILTER_OPTIONS.map((option) => (
							<option key={option.value} value={option.value}>
								{option.label}
							</option>
						))}
					</select>
				</label>
				<label className="col-span-2 flex flex-col gap-0.5">
					<span className={labelClass}>City</span>
					<input type="text" className={fieldClass} value={cityInput} placeholder="Exact city name" maxLength={80} onChange={(event) => setCityInput(event.target.value)} />
				</label>
			</div>
			<fieldset>
				<legend className={labelClass}>Status (any of)</legend>
				<div className="mt-1 flex flex-wrap gap-1">
					{STATUS_OPTIONS.map((status) => {
						const isActive = values.statuses.includes(status);
						return (
							<button
								key={status}
								type="button"
								aria-pressed={isActive}
								onClick={() => toggleStatus(status)}
								className={classNames(
									"rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition-colors",
									isActive
										? "bg-[var(--color-accent-100)] text-[var(--color-accent-800)]"
										: "border border-[var(--color-ink-200)] text-[var(--color-ink-600)] hover:bg-[var(--color-canvas-deep)]",
								)}
							>
								{STATUS_LABELS[status] ?? status}
							</button>
						);
					})}
				</div>
			</fieldset>
			{hasAny ? (
				<button
					type="button"
					onClick={() => {
						setCityInput("");
						onChange({ status: null, payment: null, delivery: null, city: null, from: null, to: null });
					}}
					className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-accent-700)] hover:text-[var(--color-accent-800)]"
				>
					<X size={11} aria-hidden /> Clear filters
				</button>
			) : null}
		</div>
	);
}
