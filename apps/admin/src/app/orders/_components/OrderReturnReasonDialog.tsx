"use client";

import { useState } from "react";
import { Button } from "@store/ui";
import { Modal } from "@/components/ui/Modal";

export type OrderReturnReasonChoice = "rto" | "customer-return";

interface OrderReturnReasonDialogProps {
	isOpen: boolean;
	/** Current order status — return to origin only applies to dispatched orders. */
	status: string;
	onCancel: () => void;
	onConfirm: (reason: OrderReturnReasonChoice) => void;
}

/**
 * Asked before an order is marked `returned`: was it never delivered (return
 * to origin — counts toward the customer's RTO flag) or returned by the
 * customer after delivery?
 */
export function OrderReturnReasonDialog({ isOpen, status, onCancel, onConfirm }: OrderReturnReasonDialogProps) {
	const canBeRto = status === "dispatched";
	const [reason, setReason] = useState<OrderReturnReasonChoice>(canBeRto ? "rto" : "customer-return");

	return (
		<Modal
			isOpen={isOpen}
			onClose={onCancel}
			title="Why did the order come back?"
			footer={
				<div className="flex justify-end gap-2">
					<Button variant="ghost" size="sm" onClick={onCancel}>
						Cancel
					</Button>
					<Button variant="primary" size="sm" onClick={() => onConfirm(reason)}>
						Mark returned
					</Button>
				</div>
			}
		>
			<fieldset className="space-y-2 text-sm">
				<legend className="sr-only">Return reason</legend>
				<label
					className={`flex items-start gap-2 rounded-[var(--radius-md)] border p-3 ${canBeRto ? "cursor-pointer border-[var(--color-ink-200)]" : "cursor-not-allowed border-[var(--color-ink-100)] opacity-60"}`}
				>
					<input type="radio" name="return-reason" value="rto" checked={reason === "rto"} disabled={!canBeRto} onChange={() => setReason("rto")} className="mt-1" />
					<span>
						<span className="font-semibold text-[var(--color-ink-900)]">Return to origin (not delivered)</span>
						<span className="block text-xs text-[var(--color-ink-600)]">Customer refused or couldn&rsquo;t be reached. Counts toward the customer&rsquo;s RTO flag.</span>
					</span>
				</label>
				<label className="flex cursor-pointer items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] p-3">
					<input type="radio" name="return-reason" value="customer-return" checked={reason === "customer-return"} onChange={() => setReason("customer-return")} className="mt-1" />
					<span>
						<span className="font-semibold text-[var(--color-ink-900)]">Customer return</span>
						<span className="block text-xs text-[var(--color-ink-600)]">Delivered, then sent back (moneyback / exchange). Use the Returns queue for claims.</span>
					</span>
				</label>
			</fieldset>
		</Modal>
	);
}
