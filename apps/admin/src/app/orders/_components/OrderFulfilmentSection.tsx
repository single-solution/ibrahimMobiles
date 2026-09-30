"use client";

import { useMemo, useState } from "react";
import { ExternalLink, ScanBarcode, Truck } from "lucide-react";
import { buildTrackingUrl, classNames, findCourier, missingSerialCount, parseCourierList, TRACKING_NUMBER_MAX_CHARS, validateSerial } from "@store/shared";
import { Button, useStoreSettings } from "@store/ui";

import { SelectField } from "@/components/forms/SelectField";
import { TextArea } from "@/components/forms/TextArea";
import { TextField } from "@/components/forms/TextField";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import type { AdminOrder } from "@/types/models";

/** Statuses where staff pack / ship — IMEI and tracking inputs are shown from confirmation on. */
const FULFILMENT_STATUSES = new Set(["confirmed", "packed", "dispatched", "delivered", "returned"]);
const TRACKING_NOTE_MAX_CHARS = 500;

interface OrderFulfilmentSectionProps {
	order: AdminOrder;
	canUpdate: boolean;
	onUpdated(order: AdminOrder): void;
}

/** Courier + tracking number + note, and IMEI / serial capture per unit (packing). */
export function OrderFulfilmentSection({ order, canUpdate, onUpdated }: OrderFulfilmentSectionProps) {
	if (!FULFILMENT_STATUSES.has(order.status)) {
		return null;
	}
	return (
		<div className="space-y-5">
			<SerialCapture key={`serials-${order.updatedAt}`} order={order} canUpdate={canUpdate} onUpdated={onUpdated} />
			{order.delivery === "courier" || order.courier || order.trackingNumber ? (
				<TrackingEditor key={`tracking-${order.updatedAt}`} order={order} canUpdate={canUpdate} onUpdated={onUpdated} />
			) : null}
		</div>
	);
}

function TrackingEditor({ order, canUpdate, onUpdated }: OrderFulfilmentSectionProps) {
	const toast = useToast();
	const { couriersJson } = useStoreSettings();
	const couriers = useMemo(() => parseCourierList(couriersJson), [couriersJson]);
	const [courier, setCourier] = useState(order.courier ?? "");
	const [trackingNumber, setTrackingNumber] = useState(order.trackingNumber ?? "");
	const [trackingNote, setTrackingNote] = useState(order.trackingNote ?? "");
	const [isSaving, setIsSaving] = useState(false);

	const isDirty = courier !== (order.courier ?? "") || trackingNumber !== (order.trackingNumber ?? "") || trackingNote !== (order.trackingNote ?? "");
	const trackingUrl = buildTrackingUrl(findCourier(couriers, courier)?.trackingUrlTemplate, trackingNumber);
	const options = [{ value: "", label: "No courier yet" }, ...couriers.map((option) => ({ value: option.slug, label: option.name }))];
	if (order.courier && !couriers.some((option) => option.slug === order.courier)) {
		options.push({ value: order.courier, label: `${order.courier} (removed from settings)` });
	}

	async function save() {
		if (!isDirty || isSaving) {
			return;
		}
		setIsSaving(true);
		try {
			const updated = await apiFetch<AdminOrder>(`/api/orders/${order.id}`, {
				method: "PUT",
				json: { courier, trackingNumber, trackingNote },
			});
			onUpdated(updated);
			toast.success("Tracking details saved");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to save tracking");
		} finally {
			setIsSaving(false);
		}
	}

	return (
		<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
			<p className="mb-3 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">
				<Truck size={12} />
				Courier &amp; tracking
			</p>
			<div className="grid gap-3 sm:grid-cols-2">
				<SelectField label="Courier" options={options} value={courier} onChange={(event) => setCourier(event.target.value)} disabled={!canUpdate || isSaving} />
				<TextField
					label="Tracking number"
					value={trackingNumber}
					onChange={(event) => setTrackingNumber(event.target.value)}
					maxLength={TRACKING_NUMBER_MAX_CHARS}
					placeholder="Consignment / CN number"
					disabled={!canUpdate || isSaving}
				/>
			</div>
			<TextArea
				label="Tracking note (shown to the customer)"
				value={trackingNote}
				onChange={(event) => setTrackingNote(event.target.value)}
				maxLength={TRACKING_NOTE_MAX_CHARS}
				rows={2}
				placeholder="e.g. Handed to rider at 5 PM — expect delivery tomorrow."
				disabled={!canUpdate || isSaving}
				containerClassName="mt-3"
			/>
			<div className="mt-3 flex flex-wrap items-center justify-between gap-2">
				{trackingUrl ? (
					<a
						href={trackingUrl}
						target="_blank"
						rel="noopener noreferrer"
						className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--color-accent-800)] hover:underline"
					>
						<ExternalLink size={12} />
						Customer tracking link (verify it opens the right page)
					</a>
				) : (
					<span className="text-[11.5px] text-[var(--color-ink-500)]">The customer gets a tracking link when the courier has a URL template in Settings → Delivery.</span>
				)}
				{canUpdate ? (
					<Button type="button" size="sm" variant="primary" onClick={() => void save()} disabled={!isDirty} isLoading={isSaving}>
						Save tracking
					</Button>
				) : null}
			</div>
		</section>
	);
}

function initialSerialDraft(order: AdminOrder): Record<string, string[]> {
	return Object.fromEntries(order.items.map((line) => [line.id, Array.from({ length: line.quantity }, (_, index) => line.serials?.[index] ?? "")]));
}

function SerialCapture({ order, canUpdate, onUpdated }: OrderFulfilmentSectionProps) {
	const toast = useToast();
	const [draft, setDraft] = useState<Record<string, string[]>>(() => initialSerialDraft(order));
	const [isSaving, setIsSaving] = useState(false);
	const lines = order.items.filter((line) => line.requiresSerial || (line.serials?.length ?? 0) > 0);
	const optionalLines = order.items.filter((line) => !line.requiresSerial && (line.serials?.length ?? 0) === 0);
	const [showOptional, setShowOptional] = useState(false);
	const visibleLines = showOptional ? order.items : lines;

	const errors = useMemo(() => {
		const result: Record<string, string> = {};
		for (const [lineId, values] of Object.entries(draft)) {
			values.forEach((value, index) => {
				if (value.trim()) {
					const validated = validateSerial(value);
					if (!validated.ok) {
						result[`${lineId}:${index}`] = validated.error;
					}
				}
			});
		}
		return result;
	}, [draft]);
	const hasErrors = Object.keys(errors).length > 0;
	const isDirty = order.items.some(
		(line) => (draft[line.id] ?? []).map((value) => value.trim()).join("|") !== Array.from({ length: line.quantity }, (_, index) => line.serials?.[index] ?? "").join("|"),
	);

	if (visibleLines.length === 0 && optionalLines.length === 0) {
		return null;
	}

	function setValue(lineId: string, index: number, value: string) {
		setDraft((current) => {
			const next = [...(current[lineId] ?? [])];
			next[index] = value;
			return { ...current, [lineId]: next };
		});
	}

	async function save() {
		if (!isDirty || hasErrors || isSaving) {
			return;
		}
		setIsSaving(true);
		try {
			const updated = await apiFetch<AdminOrder>(`/api/orders/${order.id}`, {
				method: "PUT",
				json: { itemSerials: order.items.map((line) => ({ itemId: line.id, serials: (draft[line.id] ?? []).map((value) => value.trim()).filter(Boolean) })) },
			});
			onUpdated(updated);
			toast.success("IMEI / serial numbers saved");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to save IMEI / serials");
		} finally {
			setIsSaving(false);
		}
	}

	return (
		<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
			<p className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">
				<ScanBarcode size={12} />
				IMEI / serial numbers
			</p>
			<p className="mb-3 text-[11.5px] text-[var(--color-ink-500)]">
				One per unit, recorded while packing. 15-digit IMEIs are checked automatically; required lines must be filled before dispatch.
			</p>
			<div className="space-y-4">
				{visibleLines.map((line) => {
					const missing = missingSerialCount({ quantity: line.quantity, serials: (draft[line.id] ?? []).filter((value) => value.trim()) });
					return (
						<div key={line.id}>
							<div className="mb-1.5 flex flex-wrap items-center gap-2">
								<p className="text-sm font-semibold text-[var(--color-ink-900)]">{line.productName}</p>
								{line.requiresSerial ? (
									<span
										className={classNames(
											"rounded-full px-2 py-0.5 text-[10px] font-semibold",
											missing > 0 ? "bg-[var(--color-warn-100)] text-[var(--color-warn-800)]" : "bg-[var(--color-success-50)] text-[var(--color-success-800)]",
										)}
									>
										{missing > 0 ? `Required · ${missing} missing` : "Complete"}
									</span>
								) : null}
							</div>
							<div className="grid gap-2 sm:grid-cols-2">
								{(draft[line.id] ?? []).map((value, index) => (
									<TextField
										key={`${line.id}-${index}`}
										id={`serial-${line.id}-${index}`}
										label={line.quantity > 1 ? `Unit ${index + 1}` : "IMEI / serial"}
										value={value}
										onChange={(event) => setValue(line.id, index, event.target.value)}
										placeholder="15-digit IMEI or serial"
										className="font-mono"
										errorText={errors[`${line.id}:${index}`]}
										disabled={!canUpdate || isSaving}
									/>
								))}
							</div>
						</div>
					);
				})}
			</div>
			<div className="mt-3 flex flex-wrap items-center justify-between gap-2">
				{optionalLines.length > 0 && !showOptional ? (
					<button type="button" onClick={() => setShowOptional(true)} className="text-[12px] font-medium text-[var(--color-accent-800)] hover:underline">
						Add serials for other items ({optionalLines.length})
					</button>
				) : (
					<span />
				)}
				{canUpdate ? (
					<Button type="button" size="sm" variant="primary" onClick={() => void save()} disabled={!isDirty || hasErrors} isLoading={isSaving}>
						Save IMEI / serials
					</Button>
				) : null}
			</div>
		</section>
	);
}
