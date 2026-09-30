"use client";

import { useState } from "react";
import { ClipboardList, Printer, X } from "lucide-react";
import { Button } from "@store/ui";

import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiError } from "@/lib/api";

import { STATUS_LABELS } from "./ordersCatalogConstants";

/** Mirrors `BULK_STATUS_TARGETS` in lib/orders/bulkStatus.ts (server re-validates). */
const BULK_TARGETS = ["confirmed", "packed", "dispatched", "delivered", "cancelled"] as const;

interface BulkResultRow {
	id: string;
	orderNumber?: string;
	outcome: "updated" | "skipped" | "failed";
	message?: string;
}

interface BulkResponse {
	status: string;
	updated: number;
	skipped: number;
	failed: number;
	results: BulkResultRow[];
}

interface OrdersBulkBarProps {
	selectedIds: string[];
	canUpdate: boolean;
	onClear: () => void;
	/** Called after a bulk change so the list re-seeds from the server. */
	onChanged: () => void;
}

function openPrintView(kind: "packing-slips" | "pick-list", ids: string[]) {
	window.open(`/orders/print/${kind}?ids=${ids.join(",")}`, "_blank", "noopener");
}

/**
 * Sticky action bar for the selected orders: bulk status change (each order
 * validated server-side; per-order failures listed in a dialog), packing
 * slips and pick list (open the print views in a new tab).
 */
export function OrdersBulkBar({ selectedIds, canUpdate, onClear, onChanged }: OrdersBulkBarProps) {
	const toast = useToast();
	const [target, setTarget] = useState<string>("");
	const [isApplying, setIsApplying] = useState(false);
	const [result, setResult] = useState<BulkResponse | null>(null);
	const count = selectedIds.length;

	async function applyStatus() {
		if (!target || count === 0) return;
		setIsApplying(true);
		try {
			const response = await apiFetch<BulkResponse>("/api/orders/bulk-status", { method: "POST", json: { ids: selectedIds, status: target } });
			if (response.failed > 0 || response.skipped > 0) {
				setResult(response);
			} else {
				toast.success(`${response.updated} order${response.updated === 1 ? "" : "s"} moved to ${STATUS_LABELS[response.status] ?? response.status}.`);
				onClear();
			}
			if (response.updated > 0) onChanged();
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Bulk update failed.");
		} finally {
			setIsApplying(false);
		}
	}

	return (
		<div className="shrink-0 border-t border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-3 py-2">
			<div className="flex flex-wrap items-center gap-2">
				<p className="text-[11.5px] font-semibold text-[var(--color-ink-800)]">{count} selected</p>
				<button type="button" onClick={onClear} className="inline-flex items-center gap-0.5 text-[11px] text-[var(--color-ink-500)] hover:text-[var(--color-ink-800)]">
					<X size={11} aria-hidden /> Clear
				</button>
				<div className="ml-auto flex items-center gap-1.5">
					<button
						type="button"
						disabled={count === 0}
						onClick={() => openPrintView("packing-slips", selectedIds)}
						className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] px-2 text-[11px] font-semibold text-[var(--color-ink-700)] hover:bg-[var(--color-canvas-deep)] disabled:opacity-50"
					>
						<Printer size={12} aria-hidden /> Slips
					</button>
					<button
						type="button"
						disabled={count === 0}
						onClick={() => openPrintView("pick-list", selectedIds)}
						className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] px-2 text-[11px] font-semibold text-[var(--color-ink-700)] hover:bg-[var(--color-canvas-deep)] disabled:opacity-50"
					>
						<ClipboardList size={12} aria-hidden /> Pick list
					</button>
				</div>
			</div>
			{canUpdate ? (
				<div className="mt-2 flex items-center gap-1.5">
					<label className="sr-only" htmlFor="orders-bulk-status">
						Move selected orders to
					</label>
					<select
						id="orders-bulk-status"
						value={target}
						onChange={(event) => setTarget(event.target.value)}
						className="h-8 min-w-0 flex-1 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-2 text-[12px]"
					>
						<option value="">Change status to…</option>
						{BULK_TARGETS.map((status) => (
							<option key={status} value={status}>
								{STATUS_LABELS[status] ?? status}
							</option>
						))}
					</select>
					<Button size="sm" variant="primary" disabled={!target || count === 0} isLoading={isApplying} onClick={() => void applyStatus()}>
						Apply
					</Button>
				</div>
			) : null}

			<Modal
				isOpen={result !== null}
				onClose={() => {
					setResult(null);
					onClear();
				}}
				title="Bulk status update"
				maxWidth="lg"
			>
				{result ? (
					<div className="space-y-3 text-[13px]">
						<p className="text-[var(--color-ink-700)]">
							{result.updated} updated · {result.skipped} skipped · {result.failed} failed (target: {STATUS_LABELS[result.status] ?? result.status})
						</p>
						<ul className="divide-y divide-[var(--color-ink-100)] rounded-[var(--radius-md)] border border-[var(--color-ink-100)]">
							{result.results
								.filter((row) => row.outcome !== "updated")
								.map((row) => (
									<li key={row.id} className="flex items-start justify-between gap-3 px-3 py-2">
										<span className="font-semibold text-[var(--color-ink-900)]">{row.orderNumber ?? row.id}</span>
										<span className={row.outcome === "failed" ? "text-right text-[var(--color-danger-700)]" : "text-right text-[var(--color-ink-500)]"}>{row.message}</span>
									</li>
								))}
						</ul>
					</div>
				) : null}
			</Modal>
		</div>
	);
}
