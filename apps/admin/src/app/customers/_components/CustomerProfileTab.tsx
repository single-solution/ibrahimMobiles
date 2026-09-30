"use client";

import type { FormEvent } from "react";
import { Button } from "@store/ui";
import { TextField } from "@/components/forms/TextField";
import { TextArea } from "@/components/forms/TextArea";
import { Switch } from "@/components/forms/Switch";
import { FIELD_LIMITS } from "@store/shared";
import { CustomerErrorBanner } from "./customerDetailUi";

export interface CustomerProfileTabProps {
	name: string;
	setName: (value: string) => void;
	phoneNumber: string;
	city: string;
	setCity: (value: string) => void;
	isLoyaltyMember: boolean;
	setIsLoyaltyMember: (value: boolean) => void;
	notes: string;
	setNotes: (value: string) => void;
	canManage: boolean;
	isSaving: boolean;
	saveError: string | null;
	onDismissError: () => void;
	onSubmit: (event: FormEvent) => void;
}

export function CustomerProfileTab({
	name,
	setName,
	phoneNumber,
	city,
	setCity,
	isLoyaltyMember,
	setIsLoyaltyMember,
	notes,
	setNotes,
	canManage,
	isSaving,
	saveError,
	onDismissError,
	onSubmit,
}: CustomerProfileTabProps) {
	return (
		<form onSubmit={onSubmit} className="space-y-4">
			{saveError ? <CustomerErrorBanner message={saveError} onDismiss={onDismissError} /> : null}
			<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
				<p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Profile</p>
				<p className="mb-3 text-xs text-[var(--color-ink-500)]">
					Customers sign in on the website with their phone number. You can update name, city, loyalty enrollment, and internal notes here — not the phone used for OTP.
				</p>
				<div className="mt-3 space-y-3">
					<TextField
						label="Full name"
						value={name}
						onChange={(event) => setName(event.target.value)}
						required
						disabled={!canManage}
						maxLength={FIELD_LIMITS.personName}
						placeholder="As they want it printed on invoices"
						autoComplete="name"
					/>
					<div className="grid gap-3 sm:grid-cols-2">
						<TextField
							label="Phone (sign-in ID)"
							value={phoneNumber}
							readOnly
							disabled
							hint="Set when the customer registers on the storefront. Cannot be edited here."
							maxLength={FIELD_LIMITS.phoneNumber}
							inputMode="tel"
						/>
						<TextField
							label="City"
							value={city}
							onChange={(event) => setCity(event.target.value)}
							required
							disabled={!canManage}
							maxLength={FIELD_LIMITS.city}
							placeholder="e.g. your city"
							autoComplete="address-level2"
						/>
					</div>
					<Switch
						label="Loyalty member"
						description="Marks enrollment for programme rules; balance changes happen on the Loyalty tab."
						checked={isLoyaltyMember}
						onCheckedChange={setIsLoyaltyMember}
						disabled={!canManage}
					/>
					<TextArea
						label="Internal notes"
						value={notes}
						onChange={(event) => setNotes(event.target.value)}
						rows={4}
						disabled={!canManage}
						maxLength={2_000}
						placeholder="Support context, preferences, issues to watch…"
					/>
				</div>
				{canManage ? (
					<div className="mt-4 flex justify-end">
						<Button type="submit" variant="primary" size="sm" isLoading={isSaving}>
							Save profile
						</Button>
					</div>
				) : null}
			</section>
		</form>
	);
}
