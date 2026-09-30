"use client";

import { useEffect, useMemo, useState } from "react";
import { MessageCircle, RotateCcw } from "lucide-react";
import {
	buildCustomerOrderMessage,
	CUSTOMER_MESSAGE_MAX_CHARS,
	CUSTOMER_MESSAGE_PLACEHOLDERS,
	CUSTOMER_MESSAGE_SETTING_FIELDS,
	DEFAULT_CUSTOMER_ORDER_MESSAGES,
	findUnknownPlaceholders,
	resolvePublicSiteUrl,
	sampleCustomerMessageVariables,
	type CustomerOrderMessageKind,
	type StoreSettings,
} from "@store/shared";

import { FormSection } from "@/components/forms/FormSection";
import { Switch } from "@/components/forms/Switch";
import { TextArea } from "@/components/forms/TextArea";
import { SettingsTabHero, type SettingsHeroMetric } from "@/app/settings/_components/settingsWorkspaceUi";
import { SaveableSection } from "@/app/settings/_components/settingsSaveableSection";
import type { SectionProps } from "@/app/settings/_components/settingsSectionProps";
import { apiFetch } from "@/lib/api";

const MESSAGE_KINDS: ReadonlyArray<{ kind: CustomerOrderMessageKind; title: string; when: string }> = [
	{ kind: "placed", title: "Order placed", when: "Right after checkout (every payment method)." },
	{ kind: "confirmed", title: "Order confirmed", when: "Bank transfer verified or COD order confirmed by staff." },
	{ kind: "packed", title: "Packed (optional)", when: "Order moved to Packed — only when enabled above." },
	{ kind: "dispatched", title: "Dispatched", when: "Order moved to Dispatched — includes courier, tracking number and link." },
	{ kind: "delivered", title: "Delivered", when: "Order marked Delivered." },
	{ kind: "cancelled", title: "Cancelled", when: "Cancelled by staff, by the customer, or automatically when payment/confirmation expires — {{reason}} explains why." },
	{ kind: "refunded", title: "Refunded", when: "Order marked Refunded." },
];

const NOTIFICATION_FIELDS: ReadonlyArray<keyof StoreSettings> = [
	"customerWhatsAppNotificationsEnabled",
	"customerMsgPackedEnabled",
	...Object.values(CUSTOMER_MESSAGE_SETTING_FIELDS),
];

/** Settings → Customer notifications: toggle + editable WhatsApp templates with live preview. */
export function CustomerNotificationSettings({ draft, saved, setField, onSaved, canUpdate }: SectionProps) {
	const [isGatewayConfigured, setIsGatewayConfigured] = useState<boolean | null>(null);

	useEffect(() => {
		let cancelled = false;
		void apiFetch<{ status: { otp: { connectivityPk: { apiKeyConfigured: boolean } } } }>("/api/settings/integrations")
			.then((response) => {
				if (!cancelled) {
					setIsGatewayConfigured(response.status.otp.connectivityPk.apiKeyConfigured);
				}
			})
			.catch(() => {
				// Best-effort hero status only — the templates still save without it.
				if (!cancelled) {
					setIsGatewayConfigured(null);
				}
			});
		return () => {
			cancelled = true;
		};
	}, []);

	const sample = useMemo(
		() => sampleCustomerMessageVariables(draft.siteName.trim() || "Your store", resolvePublicSiteUrl(draft.publicSiteUrl)),
		[draft.siteName, draft.publicSiteUrl],
	);
	const isLive = draft.customerWhatsAppNotificationsEnabled && isGatewayConfigured === true;
	const heroMetrics: SettingsHeroMetric[] = [
		{
			label: "Customer WhatsApp",
			value: isLive ? "Sending" : draft.customerWhatsAppNotificationsEnabled ? "Waiting for gateway" : "Off",
			hint: isGatewayConfigured === false ? "Add Connectivity.pk under Store Identity & SEO → Integrations" : "Uses the same Connectivity.pk gateway as sign-in codes",
			tone: isLive ? "good" : draft.customerWhatsAppNotificationsEnabled ? "warn" : "off",
			icon: MessageCircle,
		},
	];

	return (
		<SaveableSection
			fields={NOTIFICATION_FIELDS}
			draft={draft}
			saved={saved}
			setField={setField}
			onSaved={onSaved}
			canUpdate={canUpdate}
			hero={<SettingsTabHero metrics={heroMetrics} />}
		>
			<FormSection
				title="Order status messages"
				description="Customers get a WhatsApp message at each step. Failed sends are retried automatically for a few hours. While the gateway isn't configured nothing is sent and checkout doesn't promise WhatsApp updates."
			>
				<div className="grid gap-3">
					<Switch
						label="Send WhatsApp order updates to customers"
						description="Placed, confirmed, dispatched (with tracking), delivered, cancelled and refunded."
						checked={draft.customerWhatsAppNotificationsEnabled}
						onCheckedChange={(checked) => setField("customerWhatsAppNotificationsEnabled", checked)}
						disabled={!canUpdate}
					/>
					<Switch
						label="Also message when the order is packed"
						description="Off by default — most orders are dispatched shortly after packing."
						checked={draft.customerMsgPackedEnabled}
						onCheckedChange={(checked) => setField("customerMsgPackedEnabled", checked)}
						disabled={!canUpdate}
					/>
				</div>
			</FormSection>

			<FormSection title="Message templates" description="Use {{placeholders}} for order details. Leave a template empty to use the default. The preview uses sample order data.">
				<div className="mb-4 flex flex-wrap gap-1.5">
					{(Object.entries(CUSTOMER_MESSAGE_PLACEHOLDERS) as Array<[string, string]>).map(([name, hint]) => (
						<code key={name} title={hint} className="rounded-[var(--radius-sm)] bg-[var(--color-canvas-deep)] px-1.5 py-0.5 text-[11px] text-[var(--color-ink-700)]">
							{`{{${name}}}`}
						</code>
					))}
				</div>
				<div className="grid gap-5">
					{MESSAGE_KINDS.map(({ kind, title, when }) => {
						const field = CUSTOMER_MESSAGE_SETTING_FIELDS[kind];
						const value = draft[field];
						const unknown = findUnknownPlaceholders(value);
						const preview = buildCustomerOrderMessage(kind, sample, draft);
						const isDefault = value.trim() === DEFAULT_CUSTOMER_ORDER_MESSAGES[kind];
						return (
							<div key={kind} className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] p-3 lg:grid-cols-2">
								<div>
									<TextArea
										label={title}
										value={value}
										onChange={(event) => setField(field, event.target.value)}
										rows={4}
										maxLength={CUSTOMER_MESSAGE_MAX_CHARS}
										placeholder={DEFAULT_CUSTOMER_ORDER_MESSAGES[kind]}
										hint={unknown.length > 0 ? `Unknown placeholder: ${unknown.map((name) => `{{${name}}}`).join(", ")}` : when}
										disabled={!canUpdate || (kind === "packed" && !draft.customerMsgPackedEnabled)}
									/>
									{canUpdate && !isDefault ? (
										<button
											type="button"
											onClick={() => setField(field, DEFAULT_CUSTOMER_ORDER_MESSAGES[kind])}
											className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--color-accent-800)] hover:underline"
										>
											<RotateCcw size={11} />
											Reset to default
										</button>
									) : null}
								</div>
								<div>
									<p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-700)]">Preview</p>
									<p className="whitespace-pre-wrap rounded-[var(--radius-md)] bg-[var(--color-canvas-deep)] px-3 py-2.5 text-[12.5px] leading-relaxed text-[var(--color-ink-800)]">
										{preview}
									</p>
								</div>
							</div>
						);
					})}
				</div>
			</FormSection>
		</SaveableSection>
	);
}
