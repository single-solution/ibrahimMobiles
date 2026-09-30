import { Building2, CheckCircle2, ImageIcon } from "lucide-react";
import { formatPrice, formatStoreDateTime } from "@store/shared";
import { Button } from "@store/ui";

interface BankTransferConfirmPanelProps {
	orderNumber: string;
	totalRupees: number;
	bankTransferDetails?: {
		bankName: string;
		bankAccountTitle: string;
		bankAccountNumber: string;
		bankIban: string;
	};
	/** Panel eyebrow — e.g. "Awaiting COD advance" for cash orders that need an advance. */
	title?: string;
	/** Opens the record-payment dialog (records the transfer + confirms the order). */
	onRecordPayment?: () => void;
	/** Screenshot + reference the customer uploaded from their order page. */
	paymentProof?: { url: string; reference?: string; uploadedAt: string };
}

export function BankTransferConfirmPanel({
	orderNumber,
	totalRupees,
	bankTransferDetails,
	title = "Awaiting bank transfer",
	onRecordPayment,
	paymentProof,
}: BankTransferConfirmPanelProps) {
	const hasDetails = Boolean(bankTransferDetails?.bankAccountNumber?.trim() || bankTransferDetails?.bankIban?.trim());

	return (
		<section className="rounded-[var(--radius-md)] border border-[var(--color-warn-200)] bg-[var(--color-warn-50)] p-4">
			<div className="flex items-start gap-3">
				<span className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--color-warn-100)] text-[var(--color-warn-800)]">
					<Building2 size={16} />
				</span>
				<div className="min-w-0 flex-1">
					<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-warn-800)]">{title}</p>
					<p className="mt-1 text-sm font-semibold text-[var(--color-ink-900)]">
						{orderNumber} · {formatPrice(totalRupees)}
					</p>
					{hasDetails ? (
						<dl className="mt-3 space-y-1 text-[13px] text-[var(--color-ink-700)]">
							{bankTransferDetails?.bankName?.trim() ? (
								<div className="flex justify-between gap-3">
									<dt className="text-[var(--color-ink-500)]">Bank</dt>
									<dd className="font-medium text-[var(--color-ink-900)]">{bankTransferDetails.bankName.trim()}</dd>
								</div>
							) : null}
							{bankTransferDetails?.bankAccountTitle?.trim() ? (
								<div className="flex justify-between gap-3">
									<dt className="text-[var(--color-ink-500)]">Account title</dt>
									<dd className="font-medium text-[var(--color-ink-900)]">{bankTransferDetails.bankAccountTitle.trim()}</dd>
								</div>
							) : null}
							{bankTransferDetails?.bankAccountNumber?.trim() ? (
								<div className="flex justify-between gap-3">
									<dt className="text-[var(--color-ink-500)]">Account number</dt>
									<dd className="font-mono font-medium text-[var(--color-ink-900)]">{bankTransferDetails.bankAccountNumber.trim()}</dd>
								</div>
							) : null}
							{bankTransferDetails?.bankIban?.trim() ? (
								<div className="flex justify-between gap-3">
									<dt className="text-[var(--color-ink-500)]">IBAN</dt>
									<dd className="font-mono text-[12px] font-medium text-[var(--color-ink-900)]">{bankTransferDetails.bankIban.trim()}</dd>
								</div>
							) : null}
						</dl>
					) : (
						<p className="mt-2 text-[12.5px] text-[var(--color-warn-800)]">Bank account details are missing under Settings → Payments.</p>
					)}
					{paymentProof ? (
						<div className="mt-3 rounded-[var(--radius-md)] border border-[var(--color-warn-200)] bg-[var(--color-surface)] p-3">
							<p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-600)]">
								<ImageIcon size={12} />
								Customer uploaded proof · {formatStoreDateTime(paymentProof.uploadedAt)}
							</p>
							<a href={paymentProof.url} target="_blank" rel="noopener noreferrer" className="mt-2 block">
								{/* eslint-disable-next-line @next/next/no-img-element -- customer screenshot on storage; opens full size */}
								<img
									src={paymentProof.url}
									alt="Bank transfer screenshot"
									className="max-h-64 w-auto rounded-[var(--radius-sm)] border border-[var(--color-ink-100)] object-contain"
								/>
							</a>
							<p className="mt-2 text-[12.5px] text-[var(--color-ink-700)]">
								Reference: <span className="font-mono font-medium text-[var(--color-ink-900)]">{paymentProof.reference ?? "—"}</span>
							</p>
							<p className="mt-1 text-[11.5px] text-[var(--color-ink-500)]">
								Check the amount and reference against the bank statement before confirming — the proof and reference are saved on the payment record.
							</p>
						</div>
					) : (
						<p className="mt-3 text-[12px] text-[var(--color-ink-600)]">No screenshot uploaded on the order page yet — the customer may send it on WhatsApp instead.</p>
					)}
					<p className="mt-3 text-[12px] text-[var(--color-ink-600)]">
						{onRecordPayment
							? "Once the transfer is in the account, record it — the order moves to Confirmed and the payment is kept on the order's ledger."
							: "Confirm payment after the customer sends a WhatsApp screenshot, then move the order to Confirmed."}
					</p>
					{onRecordPayment ? (
						<Button variant="primary" size="sm" className="mt-3" leadingIcon={<CheckCircle2 size={13} />} onClick={onRecordPayment}>
							Record payment &amp; confirm
						</Button>
					) : null}
				</div>
			</div>
		</section>
	);
}
