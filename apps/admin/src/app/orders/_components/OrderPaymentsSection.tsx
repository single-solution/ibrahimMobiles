"use client";

import { useState, type FormEvent } from "react";
import { Banknote, ExternalLink, Plus, Undo2 } from "lucide-react";
import {
	formatPrice,
	formatStoreDateTime,
	ORDER_MONEY_METHOD_LABELS,
	ORDER_MONEY_METHODS,
	ORDER_MONEY_NOTE_MAX_LENGTH,
	ORDER_MONEY_REFERENCE_MAX_LENGTH,
	summarizeOrderMoney,
	type OrderMoneyMethod,
} from "@store/shared";
import { Button } from "@store/ui";
import { Modal } from "@/components/ui/Modal";
import { StatusPill } from "@/components/shared/StatusPill";
import { SelectField } from "@/components/forms/SelectField";
import { TextField } from "@/components/forms/TextField";
import { TextArea } from "@/components/forms/TextArea";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import type { AdminOrder } from "@/types/models";

const METHOD_OPTIONS = ORDER_MONEY_METHODS.map((method) => ({ value: method, label: ORDER_MONEY_METHOD_LABELS[method] }));

/** Money summary for any admin order DTO (falls back to computing it for older responses). */
export function orderMoneyOf(order: Pick<AdminOrder, "money" | "payments" | "refunds" | "totals">) {
	return order.money ?? summarizeOrderMoney({ totalRupees: order.totals.totalRupees, payments: order.payments, refunds: order.refunds });
}

/** "Partially refunded" / "Refunded" badge, or null. */
export function RefundStateBadge({ order }: { order: Pick<AdminOrder, "money" | "payments" | "refunds" | "totals"> }) {
	const { refundState } = orderMoneyOf(order);
	if (refundState === "partial") {
		return <StatusPill tone="warn">Partially refunded</StatusPill>;
	}
	if (refundState === "full") {
		return <StatusPill tone="danger">Fully refunded</StatusPill>;
	}
	return null;
}

export interface PaymentPrefill {
	amount: number;
	method: OrderMoneyMethod;
	reference?: string;
	proofUrl?: string;
	note?: string;
	/** Also move the order from pending-payment to confirmed. */
	confirmOrder?: boolean;
	title?: string;
}

interface OrderPaymentsSectionProps {
	order: AdminOrder;
	canRecordPayment: boolean;
	canRefund: boolean;
	onUpdated: (order: AdminOrder) => void;
	/** Opens the record-payment dialog with these values (e.g. from the bank transfer panel). */
	prefill?: PaymentPrefill | null;
	onPrefillConsumed?: () => void;
}

/** Payments received + refunds paid out, with record-payment / record-refund dialogs. */
export function OrderPaymentsSection({ order, canRecordPayment, canRefund, onUpdated, prefill, onPrefillConsumed }: OrderPaymentsSectionProps) {
	const [isRefundOpen, setIsRefundOpen] = useState(false);
	const [manualPayment, setManualPayment] = useState<PaymentPrefill | null>(null);
	const money = orderMoneyOf(order);
	const payments = order.payments ?? [];
	const refunds = order.refunds ?? [];
	const isClosed = order.status === "cancelled" || order.status === "refunded";
	const paymentDialog = prefill ?? manualPayment;

	function defaultPaymentPrefill(): PaymentPrefill {
		const isCashDue = order.payment === "cod" && (order.status === "dispatched" || order.status === "delivered");
		return {
			amount: money.balanceDueRupees || order.totals.totalRupees,
			method: isCashDue || order.payment === "cod" ? "cash" : "bank-transfer",
			title: isCashDue ? "Record cash collected" : "Record payment",
		};
	}

	return (
		<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Payments &amp; refunds</p>
					<RefundStateBadge order={order} />
				</div>
				<div className="flex flex-wrap gap-1.5">
					{canRecordPayment && !isClosed ? (
						<Button variant="outline" size="sm" leadingIcon={<Plus size={12} />} onClick={() => setManualPayment(defaultPaymentPrefill())}>
							{order.payment === "cod" && (order.status === "dispatched" || order.status === "delivered") ? "Record cash collected" : "Record payment"}
						</Button>
					) : null}
					{canRefund && money.refundableRupees > 0 ? (
						<Button variant="outline" size="sm" leadingIcon={<Undo2 size={12} />} onClick={() => setIsRefundOpen(true)}>
							Record refund
						</Button>
					) : null}
				</div>
			</div>

			<dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
				<MoneyStat label="Paid" value={formatPrice(money.paidRupees)} />
				<MoneyStat label="Refunded" value={formatPrice(money.refundedRupees)} />
				<MoneyStat label="Net received" value={formatPrice(money.netPaidRupees)} strong />
				<MoneyStat label={order.payment === "cod" ? "Cash still due" : "Balance due"} value={formatPrice(money.balanceDueRupees)} />
			</dl>
			{(order.codAdvanceRupees ?? 0) > 0 ? (
				<p className="mt-2 text-xs text-[var(--color-ink-600)]">
					COD advance required before dispatch: <strong>{formatPrice(order.codAdvanceRupees ?? 0)}</strong> by bank transfer.
				</p>
			) : null}

			{payments.length + refunds.length > 0 ? (
				<ul className="mt-3 divide-y divide-[var(--color-ink-100)] border-t border-[var(--color-ink-100)] text-sm">
					{payments.map((entry) => (
						<li key={`p-${entry.id}`} className="flex flex-wrap items-start justify-between gap-2 py-2">
							<div className="min-w-0">
								<p className="font-medium text-[var(--color-ink-900)]">
									<Banknote size={12} className="mr-1 inline-block align-[-1px] text-[var(--color-success-700)]" />
									{ORDER_MONEY_METHOD_LABELS[entry.method] ?? entry.method}
									{entry.reference ? <span className="text-[var(--color-ink-500)]"> · Ref {entry.reference}</span> : null}
								</p>
								<p className="text-xs text-[var(--color-ink-500)]">
									{formatStoreDateTime(entry.recordedAt)}
									{entry.recordedByName ? ` · ${entry.recordedByName}` : ""}
									{entry.note ? ` · ${entry.note}` : ""}
								</p>
								{entry.proofUrl ? (
									<a
										href={entry.proofUrl}
										target="_blank"
										rel="noopener noreferrer"
										className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-accent-700)] hover:underline"
									>
										<ExternalLink size={11} /> Proof
									</a>
								) : null}
							</div>
							<p className="font-semibold tabular-nums text-[var(--color-ink-900)]">{formatPrice(entry.amount)}</p>
						</li>
					))}
					{refunds.map((entry) => (
						<li key={`r-${entry.id}`} className="flex flex-wrap items-start justify-between gap-2 py-2">
							<div className="min-w-0">
								<p className="font-medium text-[var(--color-ink-900)]">
									<Undo2 size={12} className="mr-1 inline-block align-[-1px] text-[var(--color-danger-700)]" />
									Refund · {ORDER_MONEY_METHOD_LABELS[entry.method] ?? entry.method}
									{entry.reference ? <span className="text-[var(--color-ink-500)]"> · Ref {entry.reference}</span> : null}
								</p>
								<p className="text-xs text-[var(--color-ink-500)]">
									{formatStoreDateTime(entry.recordedAt)}
									{entry.recordedByName ? ` · ${entry.recordedByName}` : ""} · {entry.reason}
								</p>
							</div>
							<p className="font-semibold tabular-nums text-[var(--color-danger-700)]">−{formatPrice(entry.amount)}</p>
						</li>
					))}
				</ul>
			) : (
				<p className="mt-3 text-xs text-[var(--color-ink-500)]">No payments recorded yet.</p>
			)}

			{paymentDialog ? (
				<RecordPaymentModal
					order={order}
					prefill={paymentDialog}
					onClose={() => {
						setManualPayment(null);
						onPrefillConsumed?.();
					}}
					onRecorded={(updated) => {
						setManualPayment(null);
						onPrefillConsumed?.();
						onUpdated(updated);
					}}
				/>
			) : null}
			{isRefundOpen ? (
				<RecordRefundModal
					order={order}
					maxRupees={money.refundableRupees}
					onClose={() => setIsRefundOpen(false)}
					onRecorded={(updated) => {
						setIsRefundOpen(false);
						onUpdated(updated);
					}}
				/>
			) : null}
		</section>
	);
}

function MoneyStat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
	return (
		<div className="rounded-[var(--radius-sm)] bg-[var(--color-canvas-deep)] px-2.5 py-2">
			<dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">{label}</dt>
			<dd className={strong ? "mt-0.5 font-semibold tabular-nums text-[var(--color-ink-900)]" : "mt-0.5 tabular-nums text-[var(--color-ink-800)]"}>{value}</dd>
		</div>
	);
}

function RecordPaymentModal({ order, prefill, onClose, onRecorded }: { order: AdminOrder; prefill: PaymentPrefill; onClose: () => void; onRecorded: (order: AdminOrder) => void }) {
	const toast = useToast();
	const [amount, setAmount] = useState(String(prefill.amount || ""));
	const [method, setMethod] = useState<OrderMoneyMethod>(prefill.method);
	const [reference, setReference] = useState(prefill.reference ?? "");
	const [proofUrl, setProofUrl] = useState(prefill.proofUrl ?? "");
	const [note, setNote] = useState(prefill.note ?? "");
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function handleSubmit(event: FormEvent) {
		event.preventDefault();
		if (isSaving) return;
		setIsSaving(true);
		setError(null);
		try {
			const updated = await apiFetch<AdminOrder>(`/api/orders/${order.id}/payments`, {
				method: "POST",
				json: {
					amount: Number(amount),
					method,
					reference: reference || undefined,
					proofUrl: proofUrl || undefined,
					note: note || undefined,
					confirmOrder: prefill.confirmOrder === true,
				},
			});
			toast.success(prefill.confirmOrder ? "Payment recorded and order confirmed" : "Payment recorded");
			onRecorded(updated);
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Failed to record payment");
			setIsSaving(false);
		}
	}

	return (
		<Modal
			isOpen
			onClose={onClose}
			title={prefill.title ?? "Record payment"}
			footer={
				<div className="flex justify-end gap-2">
					<Button variant="ghost" size="sm" onClick={onClose} disabled={isSaving}>
						Cancel
					</Button>
					<Button variant="primary" size="sm" type="submit" form="record-payment-form" isLoading={isSaving}>
						{prefill.confirmOrder ? "Record & confirm order" : "Record payment"}
					</Button>
				</div>
			}
		>
			<form id="record-payment-form" onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
				<TextField label="Amount" type="number" min={1} step={1} value={amount} onChange={(event) => setAmount(event.target.value)} required aria-invalid={Boolean(error)} />
				<SelectField label="Method" options={METHOD_OPTIONS} value={method} onChange={(event) => setMethod(event.target.value as OrderMoneyMethod)} />
				<TextField
					label="Reference (optional)"
					value={reference}
					maxLength={ORDER_MONEY_REFERENCE_MAX_LENGTH}
					onChange={(event) => setReference(event.target.value)}
					placeholder="Bank ref / receipt no."
				/>
				<TextField label="Proof link (optional)" value={proofUrl} onChange={(event) => setProofUrl(event.target.value)} placeholder="https://…" />
				<TextArea label="Note (optional)" rows={2} value={note} maxLength={ORDER_MONEY_NOTE_MAX_LENGTH} onChange={(event) => setNote(event.target.value)} />
				{error ? (
					<p role="alert" className="text-xs text-[var(--color-danger-700)]">
						{error}
					</p>
				) : null}
			</form>
		</Modal>
	);
}

function RecordRefundModal({ order, maxRupees, onClose, onRecorded }: { order: AdminOrder; maxRupees: number; onClose: () => void; onRecorded: (order: AdminOrder) => void }) {
	const toast = useToast();
	const [amount, setAmount] = useState(String(maxRupees));
	const [method, setMethod] = useState<OrderMoneyMethod>(order.payment === "cod" ? "cash" : "bank-transfer");
	const [reference, setReference] = useState("");
	const [reason, setReason] = useState("");
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const numericAmount = Number(amount);
	const isFull = numericAmount >= maxRupees;

	async function handleSubmit(event: FormEvent) {
		event.preventDefault();
		if (isSaving) return;
		setIsSaving(true);
		setError(null);
		try {
			const updated = await apiFetch<AdminOrder>(`/api/orders/${order.id}/refunds`, {
				method: "POST",
				json: { amount: numericAmount, method, reference: reference || undefined, reason },
			});
			toast.success(updated.status === "refunded" ? "Refund recorded — order refunded" : "Partial refund recorded");
			onRecorded(updated);
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Failed to record refund");
			setIsSaving(false);
		}
	}

	return (
		<Modal
			isOpen
			onClose={onClose}
			title="Record refund"
			footer={
				<div className="flex justify-end gap-2">
					<Button variant="ghost" size="sm" onClick={onClose} disabled={isSaving}>
						Cancel
					</Button>
					<Button variant="danger" size="sm" type="submit" form="record-refund-form" isLoading={isSaving}>
						{isFull ? "Record full refund" : "Record partial refund"}
					</Button>
				</div>
			}
		>
			<form id="record-refund-form" onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
				<TextField
					label="Amount"
					type="number"
					min={1}
					max={maxRupees}
					step={1}
					value={amount}
					onChange={(event) => setAmount(event.target.value)}
					hint={`Up to ${formatPrice(maxRupees)} (what the order still holds). A full refund marks the order refunded; less keeps its status.`}
					required
				/>
				<SelectField label="Method" options={METHOD_OPTIONS} value={method} onChange={(event) => setMethod(event.target.value as OrderMoneyMethod)} />
				<TextField label="Reference (optional)" value={reference} maxLength={ORDER_MONEY_REFERENCE_MAX_LENGTH} onChange={(event) => setReference(event.target.value)} />
				<TextArea label="Reason" rows={2} value={reason} maxLength={ORDER_MONEY_NOTE_MAX_LENGTH} onChange={(event) => setReason(event.target.value)} required />
				{error ? (
					<p role="alert" className="text-xs text-[var(--color-danger-700)]">
						{error}
					</p>
				) : null}
			</form>
		</Modal>
	);
}
