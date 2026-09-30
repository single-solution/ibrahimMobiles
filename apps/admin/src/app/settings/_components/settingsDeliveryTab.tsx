"use client";

import { Truck } from "lucide-react";
import { formatPrice, STORE_CURRENCY_SYMBOL } from "@store/shared";
import { FormSection } from "@/components/forms/FormSection";
import { SettingsTabHero, type SettingsHeroMetric } from "@/app/settings/_components/settingsWorkspaceUi";
import { NumberField, SaveableSection } from "@/app/settings/_components/settingsSaveableSection";
import { CourierListEditor } from "@/app/settings/_components/CourierListEditor";
import { TextField } from "@/components/forms/TextField";
import type { SectionProps } from "@/app/settings/_components/settingsSectionProps";

export function DeliverySettings({ draft, saved, setField, onSaved, canUpdate }: SectionProps) {
	const threshold = Math.max(0, Math.floor(draft.freeDeliveryThresholdRupees));
	const flatFee = Math.max(0, Math.floor(draft.courierFlatFeeRupees));
	const heroMetrics: SettingsHeroMetric[] = [
		{
			label: "Courier fee",
			value: flatFee > 0 ? formatPrice(flatFee) : "Free",
			hint: "Charged when delivery is not waived",
			tone: flatFee > 0 ? "neutral" : "good",
			icon: Truck,
		},
		{
			label: "Free delivery from",
			value: threshold > 0 ? `${formatPrice(threshold)}+` : "Disabled",
			hint: threshold > 0 ? "Subtotal after offers at or above this ships free" : "Threshold off — only offers can waive delivery",
			tone: threshold > 0 ? "good" : "off",
			icon: Truck,
		},
	];
	return (
		<SaveableSection
			fields={["freeDeliveryThresholdRupees", "courierFlatFeeRupees", "couriersJson", "orderPrepSlaText", "courierDeliverySlaText", "pickupReadySlaText"] as const}
			draft={draft}
			saved={saved}
			setField={setField}
			onSaved={onSaved}
			canUpdate={canUpdate}
			hero={<SettingsTabHero metrics={heroMetrics} />}
		>
			<FormSection title="Delivery rules" description="Applied at checkout for courier delivery. Offer free-shipping rules stack on top.">
				<div className="grid gap-4 sm:grid-cols-2">
					<NumberField
						label={`Courier flat fee (${STORE_CURRENCY_SYMBOL})`}
						value={draft.courierFlatFeeRupees}
						onChange={(value) => setField("courierFlatFeeRupees", value)}
						trailingAddon={STORE_CURRENCY_SYMBOL}
						placeholder="e.g. 1500"
						hint="Charged when the cart is below the free-delivery threshold and no free-shipping offer applies."
						disabled={!canUpdate}
					/>
					<NumberField
						label={`Free delivery over (${STORE_CURRENCY_SYMBOL})`}
						value={draft.freeDeliveryThresholdRupees}
						onChange={(value) => setField("freeDeliveryThresholdRupees", value)}
						trailingAddon={STORE_CURRENCY_SYMBOL}
						placeholder="e.g. 50000"
						hint="Subtotal after offers at or above this amount ships free. Set to 0 to disable threshold-based free delivery."
						disabled={!canUpdate}
					/>
				</div>
			</FormSection>
			<FormSection
				title="Couriers & tracking links"
				description="Staff pick a courier and enter the tracking number on each order; the customer gets a tracking link built from the template ({{tracking}} is replaced with the number)."
			>
				<CourierListEditor value={draft.couriersJson} onChange={(json) => setField("couriersJson", json)} disabled={!canUpdate} />
			</FormSection>
			<FormSection title="Order timing shown after checkout" description="Short phrases on the order-placed page. Keep them promises you can keep.">
				<div className="grid gap-4 sm:grid-cols-3">
					<TextField
						label="Order prep"
						value={draft.orderPrepSlaText}
						onChange={(event) => setField("orderPrepSlaText", event.target.value)}
						placeholder="Within 2 hours"
						maxLength={60}
						disabled={!canUpdate}
					/>
					<TextField
						label="Courier delivery"
						value={draft.courierDeliverySlaText}
						onChange={(event) => setField("courierDeliverySlaText", event.target.value)}
						placeholder="2–4 working days"
						maxLength={60}
						disabled={!canUpdate}
					/>
					<TextField
						label="Pickup ready"
						value={draft.pickupReadySlaText}
						onChange={(event) => setField("pickupReadySlaText", event.target.value)}
						placeholder="Same day"
						maxLength={60}
						disabled={!canUpdate}
					/>
				</div>
			</FormSection>
		</SaveableSection>
	);
}
