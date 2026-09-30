"use client";

import { Gift, Hourglass } from "lucide-react";
import { STORE_SETTING_GROUPS } from "@store/shared";
import { FormSection } from "@/components/forms/FormSection";
import { SettingsTabHero, type SettingsHeroMetric } from "@/app/settings/_components/settingsWorkspaceUi";
import { NumberField, SaveableSection } from "@/app/settings/_components/settingsSaveableSection";
import type { SectionProps } from "@/app/settings/_components/settingsSectionProps";

export function LoyaltySettings({ draft, saved, setField, onSaved, canUpdate }: SectionProps) {
	const heroMetrics: SettingsHeroMetric[] = [
		{
			label: "Earn rate",
			value: draft.loyaltyEarnPercent > 0 ? `${draft.loyaltyEarnPercent}% back` : "Off",
			hint: "Points awarded per Rupee on paid orders",
			tone: draft.loyaltyEarnPercent > 0 ? "good" : "off",
			icon: Gift,
		},
		{
			label: "Points expiry",
			value: draft.loyaltyPointsExpiryMonths > 0 ? `${draft.loyaltyPointsExpiryMonths} months` : "Never",
			hint: "Unspent points expire oldest first",
			tone: draft.loyaltyPointsExpiryMonths > 0 ? "neutral" : "off",
			icon: Hourglass,
		},
	];
	return (
		<SaveableSection
			fields={STORE_SETTING_GROUPS.loyalty}
			draft={draft}
			saved={saved}
			setField={setField}
			onSaved={onSaved}
			canUpdate={canUpdate}
			hero={<SettingsTabHero metrics={heroMetrics} />}
		>
			<FormSection title="Loyalty programme" description="Earn rate shown on checkout and credited when orders are delivered, and how long unspent points last.">
				<NumberField
					label="Earn rate (% of order total)"
					value={draft.loyaltyEarnPercent}
					onChange={(value) => setField("loyaltyEarnPercent", value)}
					trailingAddon="%"
					placeholder="e.g. 1"
					hint="Points earned per Rupee on the payable order total."
					disabled={!canUpdate}
					containerClassName="w-full"
				/>
				<NumberField
					label="Points expire after (months)"
					value={draft.loyaltyPointsExpiryMonths}
					onChange={(value) => setField("loyaltyPointsExpiryMonths", Math.max(0, Math.floor(value)))}
					trailingAddon="months"
					placeholder="0 = never"
					hint="Unspent points expire this many months after they were earned (oldest first). 0 = points never expire."
					disabled={!canUpdate}
					containerClassName="w-full"
				/>
			</FormSection>
		</SaveableSection>
	);
}
