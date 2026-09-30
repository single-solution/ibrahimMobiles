"use client";

import { FileText, ShieldCheck } from "lucide-react";
import { hasPolicyContent, POLICY_DOCUMENTS, STORE_SETTING_GROUPS } from "@store/shared";
import { FormSection } from "@/components/forms/FormSection";
import { FormGrid, SettingsTabHero, type SettingsHeroMetric } from "@/app/settings/_components/settingsWorkspaceUi";
import { NumberField, SaveableSection } from "@/app/settings/_components/settingsSaveableSection";
import { PolicyDocumentEditors } from "@/app/settings/_components/PolicyDocumentEditors";
import type { SectionProps } from "@/app/settings/_components/settingsSectionProps";

export function PolicySettings({ draft, saved, setField, onSaved, canUpdate }: SectionProps) {
	const publishedCount = POLICY_DOCUMENTS.filter((doc) => hasPolicyContent(draft[doc.field])).length;
	const heroMetrics: SettingsHeroMetric[] = [
		{
			label: "Moneyback window",
			value: `${draft.moneybackDays} days`,
			hint: "Customers can request a refund within this period",
			tone: draft.moneybackDays > 0 ? "good" : "warn",
			icon: ShieldCheck,
		},
		{
			label: "Default warranty",
			value: `${draft.defaultWarrantyMonths} months`,
			hint: "Used when a product doesn't override its warranty",
			tone: draft.defaultWarrantyMonths > 0 ? "good" : "warn",
			icon: ShieldCheck,
		},
		{
			label: "Policy pages",
			value: `${publishedCount} of ${POLICY_DOCUMENTS.length} published`,
			hint: "Privacy, terms, returns, warranty, shipping",
			tone: publishedCount === POLICY_DOCUMENTS.length ? "good" : "warn",
			icon: FileText,
		},
	];
	return (
		<SaveableSection
			fields={STORE_SETTING_GROUPS.policy}
			draft={draft}
			saved={saved}
			setField={setField}
			onSaved={onSaved}
			canUpdate={canUpdate}
			hero={<SettingsTabHero metrics={heroMetrics} />}
		>
			<FormSection title="Customer policies" description="Policy values surfaced on product pages, FAQs and dispatch confirmations.">
				<FormGrid>
					<NumberField
						label="Moneyback window (days)"
						value={draft.moneybackDays}
						onChange={(value) => setField("moneybackDays", value)}
						placeholder="e.g. 7"
						hint="Number of days a customer can request a refund after delivery."
						disabled={!canUpdate}
						containerClassName="w-full"
					/>
					<NumberField
						label="Default warranty (months)"
						value={draft.defaultWarrantyMonths}
						onChange={(value) => setField("defaultWarrantyMonths", value)}
						placeholder="e.g. 12"
						hint="Used when a product doesn't override its warranty."
						disabled={!canUpdate}
						containerClassName="w-full"
					/>
				</FormGrid>
			</FormSection>

			<FormSection
				title="Policy pages"
				description="Each document is a storefront page under /policies/…, linked from the footer and the checkout agreement line. Use the rich editor for headings, lists and links."
			>
				<PolicyDocumentEditors draft={draft} setField={setField} canUpdate={canUpdate} />
			</FormSection>
		</SaveableSection>
	);
}
