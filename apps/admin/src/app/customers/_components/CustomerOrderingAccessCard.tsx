"use client";

import { useState } from "react";
import { Ban, ShieldCheck, TriangleAlert } from "lucide-react";
import { formatStoreDate } from "@store/shared";
import { Button } from "@store/ui";
import { Modal } from "@/components/ui/Modal";
import { TextArea } from "@/components/forms/TextArea";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import type { AdminCustomerRisk } from "@/types/models";

const BLOCKED_REASON_MAX_LENGTH = 300;

interface CustomerOrderingAccessCardProps {
	customerId: string;
	customerName: string;
	risk?: AdminCustomerRisk;
	blockedAt?: string;
	canManage: boolean;
	onChanged: (risk: AdminCustomerRisk, blockedAt?: string) => void;
}

/** COD safety panel on the customer detail: RTO history + block / unblock from ordering. */
export function CustomerOrderingAccessCard({ customerId, customerName, risk, blockedAt, canManage, onChanged }: CustomerOrderingAccessCardProps) {
	const toast = useToast();
	const [isDialogOpen, setIsDialogOpen] = useState(false);
	const [reason, setReason] = useState("");
	const [isSaving, setIsSaving] = useState(false);
	const isBlocked = risk?.isBlocked === true;
	const rtoCount = risk?.returnToOriginCount ?? 0;

	async function save(nextBlocked: boolean) {
		if (isSaving) return;
		setIsSaving(true);
		try {
			const result = await apiFetch<{ risk: AdminCustomerRisk; blockedAt?: string }>(`/api/customers/${customerId}/blocking`, {
				method: "PUT",
				json: { isBlocked: nextBlocked, reason: nextBlocked ? reason : undefined },
			});
			onChanged(result.risk, result.blockedAt);
			setIsDialogOpen(false);
			setReason("");
			toast.success(nextBlocked ? "Customer blocked from ordering" : "Customer can order again");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to update customer");
		} finally {
			setIsSaving(false);
		}
	}

	return (
		<section
			className={`rounded-[var(--radius-md)] border p-4 ${isBlocked ? "border-[var(--color-danger-200)] bg-[var(--color-danger-50)]" : "border-[var(--color-ink-100)] bg-[var(--color-surface)]"}`}
		>
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0">
					<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Ordering access</p>
					<p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-[var(--color-ink-900)]">
						{isBlocked ? <Ban size={14} className="text-[var(--color-danger-700)]" /> : <ShieldCheck size={14} className="text-[var(--color-success-700)]" />}
						{isBlocked ? "Blocked from placing orders" : "Can place orders"}
					</p>
					{isBlocked && risk?.blockedReason ? (
						<p className="mt-1 text-xs text-[var(--color-ink-700)]">
							Reason: {risk.blockedReason}
							{blockedAt ? ` · since ${formatStoreDate(blockedAt)}` : ""}
						</p>
					) : null}
					<p className="mt-1 flex items-center gap-1 text-xs text-[var(--color-ink-600)]">
						{risk?.isRtoFlagged ? <TriangleAlert size={12} className="text-[var(--color-warn-700)]" /> : null}
						{rtoCount === 0 ? "No orders returned to origin." : `${rtoCount} order${rtoCount === 1 ? "" : "s"} returned to origin (refused / undelivered).`}
						{risk?.isRtoFlagged ? " Flagged — consider an advance for COD." : ""}
					</p>
				</div>
				{canManage ? (
					isBlocked ? (
						<Button variant="outline" size="sm" onClick={() => void save(false)} isLoading={isSaving}>
							Unblock
						</Button>
					) : (
						<Button variant="danger" size="sm" leadingIcon={<Ban size={12} />} onClick={() => setIsDialogOpen(true)}>
							Block ordering
						</Button>
					)
				) : null}
			</div>

			<Modal
				isOpen={isDialogOpen}
				onClose={() => setIsDialogOpen(false)}
				title={`Block ${customerName}?`}
				footer={
					<div className="flex justify-end gap-2">
						<Button variant="ghost" size="sm" onClick={() => setIsDialogOpen(false)} disabled={isSaving}>
							Cancel
						</Button>
						<Button variant="danger" size="sm" onClick={() => void save(true)} isLoading={isSaving} disabled={reason.trim().length < 3}>
							Block
						</Button>
					</div>
				}
			>
				<p className="mb-3 text-sm text-[var(--color-ink-700)]">
					The customer can still sign in and see past orders, but checkout will ask them to contact the store on WhatsApp. Existing orders are not changed.
				</p>
				<TextArea
					label="Internal reason"
					rows={3}
					value={reason}
					maxLength={BLOCKED_REASON_MAX_LENGTH}
					onChange={(event) => setReason(event.target.value)}
					placeholder="e.g. Refused 3 COD parcels"
				/>
			</Modal>
		</section>
	);
}
