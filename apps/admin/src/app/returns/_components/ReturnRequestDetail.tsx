"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { MessageCircle } from "lucide-react";
import {
	buildWhatsAppLink,
	formatPrice,
	formatStoreDateTime,
	nextReturnRequestStatuses,
	ORDER_MONEY_METHOD_LABELS,
	ORDER_MONEY_METHODS,
	RETURN_REQUEST_NOTE_MAX_LENGTH,
	RETURN_REQUEST_REASON_LABELS,
	RETURN_REQUEST_STATUS_LABELS,
	RETURN_REQUEST_TYPE_LABELS,
	type OrderMoneyMethod,
	scheduleStateUpdate,
	toInternationalDigits,
	type ReturnRequestStatus,
} from "@store/shared";
import { Button } from "@store/ui";
import { StatusPill } from "@/components/shared/StatusPill";
import { WorkspaceDetailHeader } from "@/components/shared/workspaceUi";
import { SelectField } from "@/components/forms/SelectField";
import { TextArea } from "@/components/forms/TextArea";
import { TextField } from "@/components/forms/TextField";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import type { AdminReturnRequest } from "@/lib/serializers/returnRequest";
import { RETURN_ACTION_LABELS, RETURN_STATUS_TONE } from "./returnsUi";

interface ReturnRequestDetailProps {
	requestId: string;
	canUpdate: boolean;
	canRefund: boolean;
	onBack: () => void;
	onChanged: (request: AdminReturnRequest) => void;
}

const METHOD_OPTIONS = ORDER_MONEY_METHODS.map((method) => ({ value: method, label: ORDER_MONEY_METHOD_LABELS[method] }));

export function ReturnRequestDetail({ requestId, canUpdate, canRefund, onBack, onChanged }: ReturnRequestDetailProps) {
	const toast = useToast();
	const [request, setRequest] = useState<AdminReturnRequest | null>(null);
	const [pendingStatus, setPendingStatus] = useState<ReturnRequestStatus | null>(null);
	const [note, setNote] = useState("");
	const [isSavingNote, setIsSavingNote] = useState(false);

	const load = useCallback(async () => {
		try {
			setRequest(await apiFetch<AdminReturnRequest>(`/api/return-requests/${requestId}`));
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to load claim");
			onBack();
		}
	}, [requestId, toast, onBack]);

	useEffect(() => {
		scheduleStateUpdate(() => {
			void load();
		});
	}, [load]);

	function applyUpdate(updated: AdminReturnRequest) {
		setRequest(updated);
		onChanged(updated);
	}

	async function handleAddNote(event: FormEvent) {
		event.preventDefault();
		if (!note.trim() || isSavingNote) return;
		setIsSavingNote(true);
		try {
			applyUpdate(await apiFetch<AdminReturnRequest>(`/api/return-requests/${requestId}`, { method: "PUT", json: { action: "note", note } }));
			setNote("");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to add note");
		} finally {
			setIsSavingNote(false);
		}
	}

	if (!request) {
		return <div className="flex flex-1 items-center justify-center text-sm text-[var(--color-ink-500)]">Loading claim…</div>;
	}

	const nextStatuses = nextReturnRequestStatuses(request.status);

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<WorkspaceDetailHeader
				onBack={onBack}
				backLabel="Back to returns"
				title={`${request.reference} · ${RETURN_REQUEST_TYPE_LABELS[request.type]}`}
				subtitle={`Raised ${formatStoreDateTime(request.createdAt)} · order ${request.orderNumber}`}
				badge={<StatusPill tone={RETURN_STATUS_TONE[request.status]}>{RETURN_REQUEST_STATUS_LABELS[request.status]}</StatusPill>}
			/>
			<div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4 md:px-5">
				{canUpdate && nextStatuses.length > 0 ? (
					<section className="flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-3">
						<span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Next step</span>
						{nextStatuses.map((status) => (
							<Button
								key={status}
								size="sm"
								variant={status === "rejected" ? "danger" : "outline"}
								onClick={() => setPendingStatus(status)}
								disabled={status === "refunded" && !canRefund}
								title={status === "refunded" && !canRefund ? "Needs the refund permission" : undefined}
							>
								{RETURN_ACTION_LABELS[status]}
							</Button>
						))}
					</section>
				) : null}

				<section className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4 sm:grid-cols-2">
					<div>
						<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Customer</p>
						<p className="mt-1 text-sm font-semibold text-[var(--color-ink-900)]">{request.customer.name}</p>
						<p className="text-xs text-[var(--color-ink-600)]">{request.customer.phoneNumber}</p>
						<div className="mt-2 flex flex-wrap gap-1.5">
							{request.customer.phoneNumber ? (
								<a
									href={buildWhatsAppLink(
										`Salam! About your ${RETURN_REQUEST_TYPE_LABELS[request.type].toLowerCase()} ${request.reference} (order ${request.orderNumber}).`,
										toInternationalDigits(request.customer.phoneNumber),
									)}
									target="_blank"
									rel="noopener noreferrer"
									className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-accent-700)] hover:underline"
								>
									<MessageCircle size={12} /> WhatsApp
								</a>
							) : null}
							<Link href={`/orders?order=${request.orderId}`} className="text-xs font-medium text-[var(--color-accent-700)] hover:underline">
								Open order
							</Link>
						</div>
					</div>
					<div>
						<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Reason</p>
						<p className="mt-1 text-sm font-semibold text-[var(--color-ink-900)]">{RETURN_REQUEST_REASON_LABELS[request.reason]}</p>
						{request.details ? <p className="mt-1 whitespace-pre-line text-xs text-[var(--color-ink-700)]">{request.details}</p> : null}
						{request.refundedRupees > 0 ? <p className="mt-2 text-xs text-[var(--color-ink-700)]">Refunded through this claim: {formatPrice(request.refundedRupees)}</p> : null}
					</div>
				</section>

				<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
					<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Items</p>
					<ul className="mt-2 divide-y divide-[var(--color-ink-100)] text-sm">
						{request.items.map((item) => (
							<li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
								<div className="min-w-0">
									<p className="font-semibold text-[var(--color-ink-900)]">{item.productName}</p>
									<p className="text-xs text-[var(--color-ink-500)]">
										{item.variantSummary}
										{item.serial ? ` · IMEI / S/N ${item.serial}` : ""}
									</p>
								</div>
								<div className="flex items-center gap-2 text-xs">
									<span className="font-medium">× {item.quantity}</span>
									{item.restocked ? <StatusPill tone="success">Restocked</StatusPill> : item.restock === false ? <StatusPill tone="neutral">Not restocked</StatusPill> : null}
								</div>
							</li>
						))}
					</ul>
				</section>

				{request.photos.length > 0 ? (
					<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
						<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Photos</p>
						<div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
							{request.photos.map((url, index) => (
								<a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-[var(--radius-sm)] border border-[var(--color-ink-100)]">
									{/* eslint-disable-next-line @next/next/no-img-element -- customer upload on storage host; thumbnails only */}
									<img src={url} alt={`Customer photo ${index + 1}`} className="aspect-square w-full object-cover" loading="lazy" />
								</a>
							))}
						</div>
					</section>
				) : null}

				<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
					<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Staff notes</p>
					{request.staffNotes.length > 0 ? (
						<ul className="mt-2 space-y-2 text-sm">
							{request.staffNotes.map((entry) => (
								<li key={entry.id} className="rounded-[var(--radius-sm)] bg-[var(--color-canvas-deep)] px-3 py-2">
									<p className="whitespace-pre-line text-[var(--color-ink-800)]">{entry.note}</p>
									<p className="mt-0.5 text-[11px] text-[var(--color-ink-500)]">
										{entry.authorName} · {formatStoreDateTime(entry.createdAt)}
									</p>
								</li>
							))}
						</ul>
					) : (
						<p className="mt-2 text-xs text-[var(--color-ink-500)]">No notes yet.</p>
					)}
					{canUpdate ? (
						<form onSubmit={(event) => void handleAddNote(event)} className="mt-3 space-y-2">
							<TextArea label="Add note" rows={2} value={note} maxLength={RETURN_REQUEST_NOTE_MAX_LENGTH} onChange={(event) => setNote(event.target.value)} />
							<Button type="submit" size="sm" variant="outline" isLoading={isSavingNote} disabled={!note.trim()}>
								Save note
							</Button>
						</form>
					) : null}
				</section>

				<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
					<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">History</p>
					<ol className="mt-2 space-y-1.5 text-xs text-[var(--color-ink-700)]">
						{request.history.map((entry) => (
							<li key={entry.id}>
								<span className="font-semibold text-[var(--color-ink-900)]">{RETURN_REQUEST_STATUS_LABELS[entry.to]}</span> · {formatStoreDateTime(entry.occurredAt)} ·{" "}
								{entry.actorKind === "customer" ? "Customer" : (entry.actorName ?? entry.actorKind)}
								{entry.note ? ` — ${entry.note}` : ""}
							</li>
						))}
					</ol>
				</section>
			</div>

			{pendingStatus ? (
				<ReturnTransitionDialog
					request={request}
					to={pendingStatus}
					onClose={() => setPendingStatus(null)}
					onDone={(updated) => {
						setPendingStatus(null);
						applyUpdate(updated);
						toast.success(`Claim ${RETURN_REQUEST_STATUS_LABELS[updated.status].toLowerCase()}`);
					}}
				/>
			) : null}
		</div>
	);
}

function ReturnTransitionDialog({
	request,
	to,
	onClose,
	onDone,
}: {
	request: AdminReturnRequest;
	to: ReturnRequestStatus;
	onClose: () => void;
	onDone: (request: AdminReturnRequest) => void;
}) {
	const refundable = request.orderMoney?.refundableRupees ?? 0;
	const [note, setNote] = useState("");
	const [restock, setRestock] = useState<Record<string, boolean>>(() =>
		Object.fromEntries(request.items.map((item) => [item.id, request.type === "return" || request.type === "exchange"])),
	);
	const [amount, setAmount] = useState(String(refundable || ""));
	const [method, setMethod] = useState<OrderMoneyMethod>(request.orderPayment === "cod" ? "cash" : "bank-transfer");
	const [reference, setReference] = useState("");
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function submit() {
		if (isSaving) return;
		setIsSaving(true);
		setError(null);
		try {
			const updated = await apiFetch<AdminReturnRequest>(`/api/return-requests/${request.id}`, {
				method: "PUT",
				json: {
					action: "transition",
					to,
					note: note || undefined,
					...(to === "received" ? { restock } : {}),
					...(to === "refunded" ? { refund: { amount: Number(amount), method, reference: reference || undefined } } : {}),
				},
			});
			onDone(updated);
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Update failed");
			setIsSaving(false);
		}
	}

	return (
		<Modal
			isOpen
			onClose={onClose}
			title={`${RETURN_ACTION_LABELS[to]} · ${request.reference}`}
			footer={
				<div className="flex justify-end gap-2">
					<Button variant="ghost" size="sm" onClick={onClose} disabled={isSaving}>
						Cancel
					</Button>
					<Button variant={to === "rejected" ? "danger" : "primary"} size="sm" onClick={() => void submit()} isLoading={isSaving}>
						{RETURN_ACTION_LABELS[to]}
					</Button>
				</div>
			}
		>
			<div className="space-y-3 text-sm">
				{to === "received" ? (
					<fieldset className="space-y-2">
						<legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-700)]">Restock</legend>
						{request.items.map((item) => (
							<label key={item.id} className="flex items-center gap-2">
								<input
									type="checkbox"
									checked={restock[item.id] === true}
									disabled={item.restocked}
									onChange={(event) => setRestock((previous) => ({ ...previous, [item.id]: event.target.checked }))}
								/>
								<span>
									Put {item.quantity} × {item.productName} back in stock
									{item.restocked ? " (already restocked)" : ""}
								</span>
							</label>
						))}
						<p className="text-xs text-[var(--color-ink-500)]">Only restock devices that passed inspection and can be sold again.</p>
					</fieldset>
				) : null}
				{to === "refunded" ? (
					<>
						<TextField
							label="Refund amount"
							type="number"
							min={1}
							max={refundable}
							value={amount}
							onChange={(event) => setAmount(event.target.value)}
							hint={
								refundable > 0
									? `The order still holds ${formatPrice(refundable)}. Recorded on the order's refund ledger.`
									: "No payment is recorded on this order yet — record it on the order first."
							}
						/>
						<SelectField label="Method" options={METHOD_OPTIONS} value={method} onChange={(event) => setMethod(event.target.value as OrderMoneyMethod)} />
						<TextField label="Reference (optional)" value={reference} onChange={(event) => setReference(event.target.value)} />
					</>
				) : null}
				<TextArea label="Note (optional)" rows={2} value={note} maxLength={RETURN_REQUEST_NOTE_MAX_LENGTH} onChange={(event) => setNote(event.target.value)} />
				<p className="text-xs text-[var(--color-ink-500)]">The customer is notified on WhatsApp when notifications are enabled.</p>
				{error ? (
					<p role="alert" className="text-xs text-[var(--color-danger-700)]">
						{error}
					</p>
				) : null}
			</div>
		</Modal>
	);
}
