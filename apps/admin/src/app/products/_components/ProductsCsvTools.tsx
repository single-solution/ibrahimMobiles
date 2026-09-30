"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@store/ui";
import { classNames, formatStoreNumber } from "@store/shared";

import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import { useAdminPermissions } from "@/lib/permissionsContext";
import type { ImportPreview, ImportPreviewRow } from "@/lib/products/variantImport";

/** File downloads (plain anchors — not client-side navigation). */
const PRODUCTS_EXPORT_URL = "/api/products/export";
const IMPORT_TEMPLATE_URL = "/api/products/import/template";

/** Mirrors `VARIANT_IMPORT_MAX_CHARS` (server-enforced). */
const MAX_FILE_BYTES = 2_000_000;

interface ApplyResult {
	applied: number;
	conflicts: number;
	failed: number;
	skipped: number;
	rows: Array<{ line: number; variantId: string; productName?: string; outcome: "applied" | "conflict" | "failed" | "skipped"; message?: string }>;
}

const FIELD_LABEL: Record<string, string> = { priceRupees: "Price", quantity: "Qty", forceOutOfStock: "Sold out" };

function formatChangeValue(field: string, value: number | boolean): string {
	if (typeof value === "boolean") return value ? "yes" : "no";
	return field === "priceRupees" ? formatStoreNumber(value) : String(value);
}

function PreviewRow({ row }: { row: ImportPreviewRow }) {
	return (
		<tr className={classNames("align-top", row.status === "error" && "bg-danger-50/60")}>
			<td className="px-2 py-1.5 tabular-nums text-[var(--color-ink-500)]">{row.line}</td>
			<td className="px-2 py-1.5">
				<p className="font-medium text-[var(--color-ink-900)]">{row.productName ?? "—"}</p>
				<p className="text-[10.5px] text-[var(--color-ink-500)]">{row.variantLabel ?? row.variantId}</p>
			</td>
			<td className="px-2 py-1.5">
				{row.status === "error" ? (
					<ul className="space-y-0.5 text-[var(--color-danger-700)]">
						{row.errors.map((error) => (
							<li key={error}>{error}</li>
						))}
					</ul>
				) : row.changes.length === 0 ? (
					<span className="text-[var(--color-ink-500)]">No change</span>
				) : (
					<ul className="space-y-0.5">
						{row.changes.map((change) => (
							<li key={change.field}>
								<span className="text-[var(--color-ink-500)]">{FIELD_LABEL[change.field] ?? change.field}:</span>{" "}
								<span className="line-through decoration-[var(--color-ink-300)]">{formatChangeValue(change.field, change.from)}</span> →{" "}
								<span className="font-semibold text-[var(--color-ink-900)]">{formatChangeValue(change.field, change.to)}</span>
							</li>
						))}
					</ul>
				)}
			</td>
		</tr>
	);
}

/**
 * Products toolbar: SKU-level CSV export (`data_export`) and the variant bulk
 * update (`product_update`) — upload → dry-run diff with validation errors →
 * apply (per-row conditional on the stock seen in the preview).
 */
export function ProductsCsvTools() {
	const { can } = useAdminPermissions();
	const router = useRouter();
	const toast = useToast();
	const inputRef = useRef<HTMLInputElement>(null);
	const [isOpen, setIsOpen] = useState(false);
	const [csvText, setCsvText] = useState<string | null>(null);
	const [fileName, setFileName] = useState("");
	const [preview, setPreview] = useState<ImportPreview | null>(null);
	const [result, setResult] = useState<ApplyResult | null>(null);
	const [isBusy, setIsBusy] = useState(false);

	const canExport = can("data_export");
	const canImport = can("product_update");
	if (!canExport && !canImport) {
		return null;
	}

	function reset() {
		setCsvText(null);
		setFileName("");
		setPreview(null);
		setResult(null);
		if (inputRef.current) inputRef.current.value = "";
	}

	async function handleFile(file: File | undefined) {
		reset();
		if (!file) return;
		if (file.size > MAX_FILE_BYTES) {
			toast.warn("That file is too large — split it into smaller files.");
			return;
		}
		const text = await file.text();
		setCsvText(text);
		setFileName(file.name);
		setIsBusy(true);
		try {
			setPreview(await apiFetch<ImportPreview>("/api/products/import", { method: "POST", json: { mode: "preview", csv: text } }));
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Could not read the file.");
		} finally {
			setIsBusy(false);
		}
	}

	async function apply() {
		if (!csvText || !preview) return;
		const expectedQuantities: Record<string, number> = {};
		for (const row of preview.rows) {
			if (row.status === "change" && row.expectedQuantity !== undefined) {
				expectedQuantities[row.variantId] = row.expectedQuantity;
			}
		}
		setIsBusy(true);
		try {
			const response = await apiFetch<ApplyResult>("/api/products/import", { method: "POST", json: { mode: "apply", csv: csvText, expectedQuantities } });
			setResult(response);
			if (response.applied > 0) {
				toast.success(`${response.applied} variant${response.applied === 1 ? "" : "s"} updated.`);
				router.refresh();
			}
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Import failed.");
		} finally {
			setIsBusy(false);
		}
	}

	const changeRows = preview?.rows.filter((row) => row.status !== "unchanged") ?? [];

	return (
		<>
			<div className="flex items-center gap-1">
				{canExport ? (
					<a
						href={PRODUCTS_EXPORT_URL}
						download
						className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-md)] px-2 text-[11px] font-semibold text-[var(--color-ink-600)] hover:bg-[var(--color-canvas-deep)] hover:text-[var(--color-ink-900)]"
						title="Download every variant (SKU) as CSV — edit and re-import to bulk update"
					>
						<Download size={12} aria-hidden /> Export
					</a>
				) : null}
				{canImport ? (
					<button
						type="button"
						onClick={() => {
							reset();
							setIsOpen(true);
						}}
						className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-md)] px-2 text-[11px] font-semibold text-[var(--color-ink-600)] hover:bg-[var(--color-canvas-deep)] hover:text-[var(--color-ink-900)]"
					>
						<Upload size={12} aria-hidden /> Bulk update
					</button>
				) : null}
			</div>

			<Drawer
				isOpen={isOpen}
				onClose={() => setIsOpen(false)}
				title="Bulk update prices & stock"
				description="Upload a CSV with variant_id plus price_rupees, quantity and/or force_out_of_stock. Blank cells are left unchanged."
				width="xl"
				footer={
					<div className="flex items-center justify-end gap-2">
						<Button variant="outline" size="sm" onClick={() => setIsOpen(false)}>
							Close
						</Button>
						<Button
							variant="primary"
							size="sm"
							disabled={!preview || preview.summary.changes === 0 || Boolean(result)}
							isLoading={isBusy && Boolean(preview)}
							onClick={() => void apply()}
						>
							Apply {preview ? formatStoreNumber(preview.summary.changes) : ""} change{preview?.summary.changes === 1 ? "" : "s"}
						</Button>
					</div>
				}
			>
				<div className="space-y-4 text-[12.5px]">
					<div className="flex flex-wrap items-center gap-2">
						<label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-3 py-1.5 font-semibold text-[var(--color-ink-800)] hover:bg-[var(--color-canvas-deep)]">
							<FileSpreadsheet size={14} aria-hidden />
							{fileName || "Choose CSV file"}
							<input ref={inputRef} type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => void handleFile(event.target.files?.[0])} />
						</label>
						<a href={IMPORT_TEMPLATE_URL} download className="text-[11.5px] font-semibold text-[var(--color-accent-700)] hover:text-[var(--color-accent-800)]">
							Download template
						</a>
						{canExport ? (
							<a href={PRODUCTS_EXPORT_URL} download className="text-[11.5px] font-semibold text-[var(--color-accent-700)] hover:text-[var(--color-accent-800)]">
								or a pre-filled export
							</a>
						) : null}
					</div>

					{isBusy && !preview ? <p className="text-[var(--color-ink-500)]">Checking the file…</p> : null}

					{preview?.fileError ? <p className="rounded-[var(--radius-md)] bg-danger-50 px-3 py-2 text-[var(--color-danger-700)]">{preview.fileError}</p> : null}

					{preview && !preview.fileError ? (
						<>
							<p className="text-[var(--color-ink-700)]">
								Dry run: <strong>{formatStoreNumber(preview.summary.changes)}</strong> to change · {formatStoreNumber(preview.summary.unchanged)} unchanged ·{" "}
								<span className={preview.summary.errors > 0 ? "font-semibold text-[var(--color-danger-700)]" : undefined}>
									{formatStoreNumber(preview.summary.errors)} with errors
								</span>
								{preview.summary.errors > 0 ? " (skipped on apply)" : ""}. Nothing is saved until you apply.
							</p>
							{changeRows.length > 0 ? (
								<div className="max-h-[50vh] overflow-auto rounded-[var(--radius-md)] border border-[var(--color-ink-100)]">
									<table className="w-full text-left text-[12px]">
										<thead className="sticky top-0 bg-[var(--color-canvas-deep)] text-[10px] uppercase tracking-[0.12em] text-[var(--color-ink-500)]">
											<tr>
												<th className="px-2 py-1.5">Row</th>
												<th className="px-2 py-1.5">Variant</th>
												<th className="px-2 py-1.5">Change</th>
											</tr>
										</thead>
										<tbody className="divide-y divide-[var(--color-ink-100)]">
											{changeRows.map((row) => (
												<PreviewRow key={`${row.line}-${row.variantId}`} row={row} />
											))}
										</tbody>
									</table>
								</div>
							) : null}
						</>
					) : null}

					{result ? (
						<div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] p-3">
							<p className="font-semibold text-[var(--color-ink-900)]">
								{formatStoreNumber(result.applied)} applied · {formatStoreNumber(result.conflicts)} conflicts · {formatStoreNumber(result.failed)} failed
							</p>
							<ul className="space-y-1">
								{result.rows
									.filter((row) => row.outcome === "conflict" || row.outcome === "failed")
									.map((row) => (
										<li key={`${row.line}-${row.variantId}`} className="text-[var(--color-danger-700)]">
											Row {row.line} {row.productName ? `(${row.productName})` : ""}: {row.message}
										</li>
									))}
							</ul>
						</div>
					) : null}
				</div>
			</Drawer>
		</>
	);
}
