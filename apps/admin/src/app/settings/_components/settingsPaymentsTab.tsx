"use client";

import { Banknote, Building2, Percent } from "lucide-react";
import { STORE_CURRENCY_SYMBOL, STORE_SETTING_GROUPS } from "@store/shared";
import { FormSection } from "@/components/forms/FormSection";
import { Switch } from "@/components/forms/Switch";
import { TextField } from "@/components/forms/TextField";
import { FormGrid, SettingsTabHero, type SettingsHeroMetric } from "@/app/settings/_components/settingsWorkspaceUi";
import { NumberField, SaveableSection } from "@/app/settings/_components/settingsSaveableSection";
import type { SectionProps } from "@/app/settings/_components/settingsSectionProps";

const OFFLINE_PAYMENT_FIELDS = [...STORE_SETTING_GROUPS.payments, ...STORE_SETTING_GROUPS.codSafety];

export function PaymentSettings({ draft, saved, setField, onSaved, canUpdate }: SectionProps) {
	const enabledCount = [draft.paymentBankTransferEnabled, draft.paymentCodEnabled].filter(Boolean).length;
	const heroMetrics: SettingsHeroMetric[] = [
		{
			label: "Methods at checkout",
			value: `${enabledCount} of 2`,
			hint: enabledCount === 0 ? "Checkout has no methods!" : "Live on storefront",
			tone: enabledCount === 0 ? "warn" : "good",
			icon: Building2,
		},
		{
			label: "Bank transfer",
			value: draft.paymentBankTransferEnabled ? "On" : "Off",
			tone: draft.paymentBankTransferEnabled ? "good" : "off",
			icon: Building2,
		},
		{
			label: "Cash on delivery",
			value: draft.paymentCodEnabled ? "On" : "Off",
			tone: draft.paymentCodEnabled ? "good" : "off",
			icon: Banknote,
		},
		{
			label: "COD surcharge",
			value: `${draft.codSurchargePercent || 0}%`,
			hint: draft.codSurchargePercent > 0 ? "Added to cash orders" : "No extra charge",
			tone: draft.codSurchargePercent > 0 ? "neutral" : "good",
			icon: Percent,
		},
	];

	return (
		<SaveableSection
			fields={OFFLINE_PAYMENT_FIELDS}
			draft={draft}
			saved={saved}
			setField={setField}
			onSaved={onSaved}
			canUpdate={canUpdate}
			hero={<SettingsTabHero metrics={heroMetrics} />}
		>
			<FormSection title="Methods enabled at checkout" description="Bank transfer (manual confirmation) and cash on delivery / pickup. Online card payments are not offered.">
				<FormGrid>
					<Switch
						label="Bank transfer"
						description="Customer transfers online, then uploads a payment screenshot for staff to confirm."
						checked={draft.paymentBankTransferEnabled}
						onCheckedChange={(value) => setField("paymentBankTransferEnabled", value)}
						disabled={!canUpdate}
					/>
					<Switch
						label="Cash on delivery / pickup"
						description="Pay in cash when the order is handed over."
						checked={draft.paymentCodEnabled}
						onCheckedChange={(value) => setField("paymentCodEnabled", value)}
						disabled={!canUpdate}
					/>
				</FormGrid>
			</FormSection>

			<FormSection title="Bank account details" description="Shown at checkout and on pending bank-transfer orders.">
				<FormGrid>
					<TextField label="Bank name" value={draft.bankName} onChange={(event) => setField("bankName", event.target.value)} placeholder="e.g. Meezan Bank" disabled={!canUpdate} />
					<TextField
						label="Account title"
						value={draft.bankAccountTitle}
						onChange={(event) => setField("bankAccountTitle", event.target.value)}
						placeholder="Account holder name"
						disabled={!canUpdate}
					/>
					<TextField
						label="Account number"
						value={draft.bankAccountNumber}
						onChange={(event) => setField("bankAccountNumber", event.target.value)}
						placeholder="0000000000000"
						disabled={!canUpdate}
					/>
					<TextField
						label="IBAN (optional)"
						value={draft.bankIban}
						onChange={(event) => setField("bankIban", event.target.value)}
						placeholder="PK00XXXX..."
						disabled={!canUpdate}
					/>
				</FormGrid>
			</FormSection>

			<FormSection title="Cash handling surcharge" description="Optional extra % on the merchandise subtotal when the customer picks cash on delivery.">
				<FormGrid>
					<NumberField
						label="COD surcharge %"
						value={draft.codSurchargePercent}
						onChange={(value) => setField("codSurchargePercent", value)}
						trailingAddon="%"
						placeholder="e.g. 2"
						hint="Shown on the COD chip and added to the order total at checkout."
						disabled={!canUpdate}
						containerClassName="w-full"
					/>
				</FormGrid>
			</FormSection>

			<FormSection
				title="COD safety"
				description="Limit the risk of refused parcels (return to origin). Cash orders wait for staff to confirm them by call or WhatsApp before they are packed."
			>
				<FormGrid>
					<NumberField
						label="Max COD order total"
						value={draft.codMaxOrderRupees}
						onChange={(value) => setField("codMaxOrderRupees", value)}
						trailingAddon={STORE_CURRENCY_SYMBOL}
						placeholder="0"
						hint="Orders above this must use bank transfer. 0 = no cap."
						disabled={!canUpdate}
						containerClassName="w-full"
					/>
					<NumberField
						label="Confirm COD orders within"
						value={draft.codConfirmationHours}
						onChange={(value) => setField("codConfirmationHours", value)}
						trailingAddon="hours"
						placeholder="24"
						hint="Unconfirmed cash orders are cancelled after this and their stock released. 0 = never."
						disabled={!canUpdate}
						containerClassName="w-full"
					/>
					<NumberField
						label="COD advance (flat)"
						value={draft.codAdvanceRupees}
						onChange={(value) => setField("codAdvanceRupees", value)}
						trailingAddon={STORE_CURRENCY_SYMBOL}
						placeholder="0"
						hint="Paid by bank transfer before dispatch; the rest in cash. Wins over the %. 0 = none."
						disabled={!canUpdate}
						containerClassName="w-full"
					/>
					<NumberField
						label="COD advance (% of total)"
						value={draft.codAdvancePercent}
						onChange={(value) => setField("codAdvancePercent", value)}
						trailingAddon="%"
						placeholder="0"
						hint="Used when no flat advance is set. Needs bank details above. 0 = none."
						disabled={!canUpdate}
						containerClassName="w-full"
					/>
					<NumberField
						label="Flag customers after"
						value={draft.rtoWarningThreshold}
						onChange={(value) => setField("rtoWarningThreshold", value)}
						trailingAddon="RTOs"
						placeholder="2"
						hint="Customers with this many returned-to-origin orders get a warning badge. 0 = off."
						disabled={!canUpdate}
						containerClassName="w-full"
					/>
					<Switch
						label="Require advance from flagged customers"
						description="Flagged customers must pay the COD advance above — or pay by bank transfer if no advance is set."
						checked={draft.rtoRequireAdvance}
						onCheckedChange={(value) => setField("rtoRequireAdvance", value)}
						disabled={!canUpdate}
					/>
				</FormGrid>
			</FormSection>

			<FormSection title="Checkout copy" description="Short notes the customer sees alongside each payment method.">
				<FormGrid>
					<TextField
						label="Bank transfer note"
						value={draft.paymentBankTransferNote}
						onChange={(event) => setField("paymentBankTransferNote", event.target.value)}
						placeholder="Transfer online — upload your payment screenshot after paying"
						disabled={!canUpdate}
					/>
					<TextField
						label="COD note"
						value={draft.paymentCodNote}
						onChange={(event) => setField("paymentCodNote", event.target.value)}
						placeholder="Pay when you receive your order"
						hint="Shown under the cash on delivery chip and on the order page."
						disabled={!canUpdate}
					/>
				</FormGrid>
			</FormSection>
		</SaveableSection>
	);
}
