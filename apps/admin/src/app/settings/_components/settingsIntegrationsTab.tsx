"use client";

import { useEffect, useMemo, useState } from "react";
import { CloudUpload, Gauge, MapPin, MessageCircle, Share2, Sparkles, Video } from "lucide-react";
import { STORE_SETTING_GROUPS, type OtpIntegrationStatus, type StorageIntegrationStatus } from "@store/shared";
import { apiFetch } from "@/lib/api";
import { FormSection } from "@/components/forms/FormSection";
import { TextField } from "@/components/forms/TextField";
import { Switch } from "@/components/forms/Switch";
import { FormGrid, SettingsTabHero, type SettingsHeroMetric, type SettingsHeroMetricTone } from "@/app/settings/_components/settingsWorkspaceUi";
import { SaveableSection } from "@/app/settings/_components/settingsSaveableSection";
import { IntegrationCredentialsPanel } from "@/app/settings/_components/integrationCredentialsPanel";
import type { SectionProps } from "@/app/settings/_components/settingsSectionProps";

const META_PIXEL_PATTERN = /^\d{6,20}$/;
const GA4_PATTERN = /^G-[A-Z0-9]{4,20}$/;
const GTM_PATTERN = /^GTM-[A-Z0-9]{4,12}$/;
const TIKTOK_PATTERN = /^[A-Z0-9]{16,40}$/;

function pixelStatus(value: string, pattern: RegExp): { tone: SettingsHeroMetricTone; label: string; validation?: string } {
	const trimmed = value.trim();
	if (!trimmed) {
		return { tone: "off", label: "Off" };
	}
	if (!pattern.test(trimmed)) {
		return { tone: "warn", label: "Invalid", validation: "Format doesn't match — pixel won't load." };
	}
	return { tone: "good", label: "Active" };
}

export function IntegrationsSettings({ draft, saved, setField, onSaved, canUpdate }: SectionProps) {
	const fields = useMemo(() => [...STORE_SETTING_GROUPS.social, ...STORE_SETTING_GROUPS.marketing], []);
	const [otpStatus, setOtpStatus] = useState<OtpIntegrationStatus | null>(null);
	const [storageStatus, setStorageStatus] = useState<StorageIntegrationStatus | null>(null);

	useEffect(() => {
		let cancelled = false;
		async function loadStatus() {
			try {
				const data = await apiFetch<{ otp: OtpIntegrationStatus; storage: StorageIntegrationStatus }>("/api/settings/integrations-status");
				if (!cancelled) {
					setOtpStatus(data.otp);
					setStorageStatus(data.storage);
				}
			} catch {
				// Status panel is informational — tab still works without it.
			}
		}
		void loadStatus();
		return () => {
			cancelled = true;
		};
	}, []);

	const socialLinks = [draft.socialFacebook, draft.socialInstagram, draft.socialTiktok, draft.socialYoutube, draft.socialGoogleMaps];
	const linkedCount = socialLinks.filter((value) => value.trim().length > 0).length;

	const meta = pixelStatus(draft.metaPixelId, META_PIXEL_PATTERN);
	const ga = pixelStatus(draft.googleAnalyticsId, GA4_PATTERN);
	const gtm = pixelStatus(draft.googleTagManagerId, GTM_PATTERN);
	const tiktok = pixelStatus(draft.tiktokPixelId, TIKTOK_PATTERN);

	const heroMetrics: SettingsHeroMetric[] = [
		{
			label: "Social profiles",
			value: linkedCount > 0 ? `${linkedCount} of 5 linked` : "None linked",
			hint: "Shown in the footer and About page",
			tone: linkedCount > 0 ? "good" : "off",
			icon: Share2,
		},
		{ label: "Meta Pixel", value: meta.label, tone: meta.tone, icon: Share2 },
		{ label: "Google Analytics 4", value: ga.label, tone: ga.tone, icon: Gauge },
		{ label: "Tag Manager", value: gtm.label, tone: gtm.tone, icon: Gauge },
		{ label: "TikTok Pixel", value: tiktok.label, tone: tiktok.tone, icon: Sparkles },
		{
			label: "Media storage",
			value: storageStatus?.ready ? "Ready" : "Incomplete",
			hint: storageStatus?.summary,
			tone: storageStatus?.ready ? "good" : "warn",
			icon: CloudUpload,
		},
		{
			label: "Sign-in OTP",
			value: otpStatus?.readyForProduction ? "WhatsApp Active" : "Console Logs",
			hint: otpStatus?.summary ?? "OTP codes dispatch via Connectivity.pk WhatsApp.",
			tone: otpStatus?.readyForProduction ? "good" : "off",
			icon: MessageCircle,
		},
	];

	return (
		<SaveableSection
			fields={fields}
			draft={draft}
			saved={saved}
			setField={setField}
			onSaved={onSaved}
			canUpdate={canUpdate}
			hero={
				<SettingsTabHero
					description="Social profiles, tracking pixels, staff email targets, and storage status. SMTP and R2 credentials live in deploy env."
					metrics={heroMetrics}
				/>
			}
		>
			<IntegrationCredentialsPanel canUpdate={canUpdate} />

			<FormSection title="Social profiles" description="Linked from the footer and About page. Leave a row blank to hide that platform.">
				<FormGrid cols={3}>
					<TextField
						label="Facebook URL"
						type="url"
						value={draft.socialFacebook}
						onChange={(event) => setField("socialFacebook", event.target.value)}
						placeholder="https://facebook.com/yourstore"
						inputMode="url"
						leadingIcon={<Share2 size={14} />}
						disabled={!canUpdate}
					/>
					<TextField
						label="Instagram URL"
						type="url"
						value={draft.socialInstagram}
						onChange={(event) => setField("socialInstagram", event.target.value)}
						placeholder="https://instagram.com/yourstore"
						inputMode="url"
						leadingIcon={<Share2 size={14} />}
						disabled={!canUpdate}
					/>
					<TextField
						label="TikTok URL"
						type="url"
						value={draft.socialTiktok}
						onChange={(event) => setField("socialTiktok", event.target.value)}
						placeholder="https://tiktok.com/@yourstore"
						inputMode="url"
						leadingIcon={<Sparkles size={14} />}
						disabled={!canUpdate}
					/>
					<TextField
						label="YouTube URL"
						type="url"
						value={draft.socialYoutube}
						onChange={(event) => setField("socialYoutube", event.target.value)}
						placeholder="https://youtube.com/@yourstore"
						inputMode="url"
						leadingIcon={<Video size={14} />}
						disabled={!canUpdate}
					/>
					<TextField
						label="Google Maps URL"
						type="url"
						value={draft.socialGoogleMaps}
						onChange={(event) => setField("socialGoogleMaps", event.target.value)}
						placeholder="https://goo.gl/maps/…"
						hint="Powers the 'Get directions' link on the About page."
						inputMode="url"
						leadingIcon={<MapPin size={14} />}
						disabled={!canUpdate}
					/>
				</FormGrid>
			</FormSection>

			<FormSection title="Tracking pixels" description="Paste each ID from its respective console. The storefront only loads pixels with valid IDs.">
				<FormGrid cols={3}>
					<TextField
						label="Meta (Facebook) Pixel ID"
						value={draft.metaPixelId}
						onChange={(event) => setField("metaPixelId", event.target.value)}
						placeholder="e.g. 123456789012345"
						inputMode="numeric"
						hint="6–20 digits. Events Manager → Data sources."
						errorText={meta.validation}
						disabled={!canUpdate}
					/>
					<TextField
						label="Google Analytics 4 ID"
						value={draft.googleAnalyticsId}
						onChange={(event) => setField("googleAnalyticsId", event.target.value.toUpperCase())}
						placeholder="G-XXXXXXXXXX"
						hint="G- followed by 4–20 letters/digits."
						errorText={ga.validation}
						disabled={!canUpdate}
					/>
					<TextField
						label="Google Tag Manager ID"
						value={draft.googleTagManagerId}
						onChange={(event) => setField("googleTagManagerId", event.target.value.toUpperCase())}
						placeholder="GTM-XXXXXXX"
						hint="Use this to drive tags through GTM instead."
						errorText={gtm.validation}
						disabled={!canUpdate}
					/>
					<TextField
						label="TikTok Pixel ID"
						value={draft.tiktokPixelId}
						onChange={(event) => setField("tiktokPixelId", event.target.value.toUpperCase())}
						placeholder="e.g. CXXXXXXXXXXXXXXXX"
						hint="16–40 alphanumeric characters."
						errorText={tiktok.validation}
						disabled={!canUpdate}
					/>
				</FormGrid>
				<div className="mt-4">
					<Switch
						label="GA4 is managed inside GTM"
						description={
							draft.ga4ViaGtm
								? "On — the storefront won't load GA4 directly or send gtag events; conversions (view item, add to cart, checkout, purchase) are pushed to the GTM dataLayer only. Make sure your container has a GA4 tag. Has no effect unless a GTM ID is set."
								: "Off — with both IDs set, GA4 loads directly and conversions are also pushed to the GTM dataLayer. Turn on if your GTM container has its own GA4 tag, otherwise page views and purchases are counted twice."
						}
						checked={draft.ga4ViaGtm}
						onCheckedChange={(checked) => setField("ga4ViaGtm", checked)}
						disabled={!canUpdate}
					/>
				</div>
			</FormSection>

			<FormSection
				title="Cookie consent"
				description="Meta and TikTok pixels load only after a visitor accepts marketing cookies; Google tags start in consent mode (denied) until they accept. The banner only appears when at least one tag above is set."
			>
				<Switch
					label="Show the cookie-consent banner"
					description={
						draft.consentBannerEnabled
							? "On — visitors choose Accept, Reject or Preferences. A “Cookie settings” link in the footer reopens it."
							: "Off — every configured tag loads for every visitor as if they had accepted. Only turn off if your legal advice allows it."
					}
					checked={draft.consentBannerEnabled}
					onCheckedChange={(checked) => setField("consentBannerEnabled", checked)}
					disabled={!canUpdate}
				/>
			</FormSection>
		</SaveableSection>
	);
}
