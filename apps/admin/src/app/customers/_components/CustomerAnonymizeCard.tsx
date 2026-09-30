"use client";

import { useState } from "react";
import { UserX } from "lucide-react";
import { Button } from "@store/ui";
import { formatStoreDateTime } from "@store/shared";

import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import type { AdminCustomer } from "@/types/models";

interface CustomerAnonymizeCardProps {
	customerId: string;
	anonymizedAt?: string;
	onAnonymized: (customer: AdminCustomer) => void;
}

/** Data-rights "Anonymize customer" (A24) — irreversible, behind a danger confirm. */
export function CustomerAnonymizeCard({ customerId, anonymizedAt, onAnonymized }: CustomerAnonymizeCardProps) {
	const [isConfirmOpen, setIsConfirmOpen] = useState(false);
	const [isWorking, setIsWorking] = useState(false);
	const toast = useToast();

	async function anonymize() {
		setIsConfirmOpen(false);
		setIsWorking(true);
		try {
			const updated = await apiFetch<AdminCustomer>(`/api/customers/${customerId}/anonymize`, { method: "POST", json: { confirm: true } });
			onAnonymized(updated);
			toast.success("Customer anonymized");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Could not anonymize this customer.");
		} finally {
			setIsWorking(false);
		}
	}

	return (
		<section className="rounded-[var(--radius-md)] border border-danger-200 bg-[var(--color-surface)] p-4">
			<p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-danger-700">
				<UserX size={13} aria-hidden /> Data rights
			</p>
			{anonymizedAt ? (
				<p className="mt-2 text-xs text-[var(--color-ink-600)]">
					Anonymized on {formatStoreDateTime(anonymizedAt, { day: "2-digit", month: "short", year: "numeric" })}. Order totals are kept for accounting.
				</p>
			) : (
				<>
					<p className="mt-2 text-xs text-[var(--color-ink-600)]">
						When a customer asks to be forgotten: removes their name, phone, addresses and notes, scrubs the name / phone / address on their orders, deletes their chats, stock
						alerts and wishlist, and blanks their review text. Order totals, items and statuses stay for accounting. This cannot be undone.
					</p>
					<Button type="button" variant="secondary" size="sm" className="mt-3" disabled={isWorking} onClick={() => setIsConfirmOpen(true)}>
						{isWorking ? "Anonymizing…" : "Anonymize customer"}
					</Button>
				</>
			)}
			<ConfirmDialog
				isOpen={isConfirmOpen}
				tone="danger"
				title="Anonymize this customer?"
				message="Their personal data is erased permanently from the customer record, orders, chats, alerts and reviews. They will no longer be able to sign in to this account. This cannot be undone."
				confirmLabel="Anonymize permanently"
				onConfirm={() => void anonymize()}
				onCancel={() => setIsConfirmOpen(false)}
			/>
		</section>
	);
}
