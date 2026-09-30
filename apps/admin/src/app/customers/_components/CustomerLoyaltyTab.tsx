"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@store/ui";
import { TextField } from "@/components/forms/TextField";
import { TextArea } from "@/components/forms/TextArea";
import { SelectField } from "@/components/forms/SelectField";
import { useToast } from "@/components/ui/Toast";
import { ApiError, apiFetch } from "@/lib/api";
import { FIELD_LIMITS, formatPrice, STORE_TIME_ZONE, STORE_LOCALE } from "@store/shared";
import type { AdminLoyaltyAccount } from "@/types/models";
import { CustomerErrorBanner, CustomerStatCard } from "./customerDetailUi";

const RECENT_TRANSACTIONS_PREVIEW = 8;
const ORDER_REF_INPUT_MAX = 32;

const LOYALTY_KIND_OPTIONS = [
	{ value: "earn", label: "Earn (add)" },
	{ value: "bonus", label: "Bonus (add)" },
	{ value: "redeem", label: "Redeem (subtract)" },
	{ value: "expire", label: "Expire (subtract)" },
	{ value: "adjust", label: "Adjust (signed)" },
];

export function CustomerLoyaltyTab({
	customerId,
	customerName,
	programmeRupeesPerPoint,
	account,
	canAdjust,
	onAccountUpdated,
}: {
	customerId: string;
	customerName: string;
	programmeRupeesPerPoint: number;
	account: AdminLoyaltyAccount | null;
	canAdjust: boolean;
	onAccountUpdated: (account: AdminLoyaltyAccount) => void;
}) {
	const toast = useToast();
	const [kind, setKind] = useState("earn");
	const [amount, setAmount] = useState(100);
	const [reason, setReason] = useState("");
	const [orderRef, setOrderRef] = useState("");
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const balance = account?.balance ?? 0;
	const lifetime = account?.lifetimeEarned ?? 0;

	async function handleAdjust(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!canAdjust) return;
		setIsSaving(true);
		setError(null);
		try {
			const updated = await apiFetch<AdminLoyaltyAccount>(`/api/loyalty/${customerId}/transactions`, {
				method: "POST",
				json: { kind, amount, reason, orderRef: orderRef || undefined },
			});
			onAccountUpdated(updated);
			setReason("");
			setOrderRef("");
			toast.success("Loyalty balance updated");
		} catch (err) {
			setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Failed to adjust loyalty");
		} finally {
			setIsSaving(false);
		}
	}

	return (
		<section className="space-y-3 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
			<p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Loyalty programme</p>
			{error ? <CustomerErrorBanner message={error} onDismiss={() => setError(null)} /> : null}
			{!account ? (
				<p className="text-xs text-[var(--color-ink-500)]">
					No loyalty account yet. Post a points adjustment below to open an account for {customerName} (usually created automatically when they earn points on an order).
				</p>
			) : (
				<div className="grid gap-2 sm:grid-cols-3">
					<CustomerStatCard label="Balance" value={`${balance.toLocaleString()} pts`} />
					<CustomerStatCard label="Cash value" value={formatPrice(balance * programmeRupeesPerPoint)} />
					<CustomerStatCard label="Lifetime earned" value={`${lifetime.toLocaleString()} pts`} />
				</div>
			)}

			{canAdjust ? (
				<form onSubmit={handleAdjust} className="space-y-3 border-t border-[var(--color-ink-100)] pt-3">
					<SelectField label="Adjustment kind" value={kind} onChange={(event) => setKind(event.target.value)} options={LOYALTY_KIND_OPTIONS} />
					<TextField
						label="Points"
						type="number"
						value={amount}
						onChange={(event) => setAmount(Number(event.target.value) || 0)}
						required
						inputMode="numeric"
						placeholder="e.g. 100"
						hint="Always enter a positive number — the kind above decides the sign."
					/>
					<TextField
						label="Order ref (optional)"
						value={orderRef}
						onChange={(event) => setOrderRef(event.target.value)}
						maxLength={ORDER_REF_INPUT_MAX}
						placeholder="e.g. ORD-2025-0123"
						hint="Link this adjustment to a specific order, if applicable."
					/>
					<TextArea
						label="Reason"
						value={reason}
						onChange={(event) => setReason(event.target.value)}
						rows={2}
						required
						maxLength={FIELD_LIMITS.shortText}
						placeholder="Why are you adjusting? (e.g. goodwill credit for delayed shipment)"
					/>
					<Button type="submit" variant="secondary" size="sm" isLoading={isSaving}>
						Apply adjustment
					</Button>
				</form>
			) : null}

			{account && account.transactions.length > 0 ? (
				<ul className="space-y-1.5 border-t border-[var(--color-ink-100)] pt-3">
					{account.transactions
						.slice(-RECENT_TRANSACTIONS_PREVIEW)
						.reverse()
						.map((transaction) => (
							<li key={transaction.id} className="rounded-[var(--radius-sm)] border border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-2.5 py-1.5 text-xs">
								<p className="font-semibold text-[var(--color-ink-900)]">
									{transaction.kind} · {transaction.amount > 0 ? `+${transaction.amount}` : transaction.amount} pts
								</p>
								<p className="text-[10px] text-[var(--color-ink-500)]">{new Date(transaction.occurredAt).toLocaleString(STORE_LOCALE, { timeZone: STORE_TIME_ZONE })}</p>
								<p className="text-[var(--color-ink-700)]">{transaction.reason}</p>
							</li>
						))}
				</ul>
			) : null}
		</section>
	);
}
