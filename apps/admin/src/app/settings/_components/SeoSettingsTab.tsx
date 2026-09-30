"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { applyTitleTemplate, type StoreSettings } from "@store/shared";

import { apiFetch } from "@/lib/api";
import { storedImageFromSetting } from "@/lib/seo/useSeoSettings";
import { uploadGalleryImages } from "@/components/shared/uploads/imageStaging";
import { SettingsFormPanel, SettingsLoadErrorPanel, SettingsLoadingPanel, SettingsSaveFooter, SettingsSaveHeader } from "@/app/settings/_components/settingsWorkspaceUi";
import { useToast } from "@/components/ui/Toast";
import { SeoFeedsHub } from "./SeoFeedsHub";
import { SeoCrawlPolicySection, SeoLocalSeoSection, SeoMetadataDefaultsSection, SeoVerificationsSection } from "./SeoGlobalDefaultsSections";
import { SeoLocalBusinessSection, SeoSocialPixelsSection, SeoStorefrontIdentitySection } from "./SeoStoreProfileSections";
import {
	SEO_DEFAULTS,
	STORE_FIELDS_TO_SAVE,
	asString,
	parseGeoDraft,
	parseLocalSeoDraft,
	parseRobotsDisallow,
	type SeoGlobalDraft,
	type SettingsListResponse,
} from "./seoSettingsModel";

interface SeoSettingsTabProps {
	draft: StoreSettings;
	saved: StoreSettings;
	setField<K extends keyof StoreSettings>(field: K, value: StoreSettings[K]): void;
	onSaved(settings: StoreSettings): void;
	canUpdate: boolean;
	envFallbackStorefrontUrl?: string;
}

export function SeoSettingsTab({
	draft: storeDraft,
	saved: storeSaved,
	setField: setStoreField,
	onSaved: onStoreSaved,
	canUpdate,
	envFallbackStorefrontUrl = "",
}: SeoSettingsTabProps) {
	const toast = useToast();
	const [seoDraft, setSeoDraft] = useState<SeoGlobalDraft>(SEO_DEFAULTS);
	const [seoSaved, setSeoSaved] = useState<SeoGlobalDraft>(SEO_DEFAULTS);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [reloadToken, setReloadToken] = useState(0);

	const effectiveSiteUrl = (storeDraft.publicSiteUrl?.trim() || envFallbackStorefrontUrl).replace(/\/$/, "");

	// Read the tagline through a ref so editing it doesn't refetch (and wipe)
	// the SEO draft.
	const siteTaglineRef = useRef(storeDraft.siteTagline);
	useEffect(() => {
		siteTaglineRef.current = storeDraft.siteTagline;
	});

	useEffect(() => {
		let cancelled = false;
		async function load() {
			try {
				const seoRes = await apiFetch<SettingsListResponse>("/api/settings?group=seo");
				if (cancelled) return;
				const map = new Map(seoRes.items.map((row) => [row.key, row.value] as const));
				const state: SeoGlobalDraft = {
					seoStoreName: asString(map.get("seo.storeName")),
					titleTemplate: asString(map.get("seo.titleTemplate"), SEO_DEFAULTS.titleTemplate),
					defaultDescription: asString(map.get("seo.defaultDescription"), siteTaglineRef.current),
					ogImageDefault: storedImageFromSetting(map.get("seo.ogImageDefault")),
					googleSiteVerification: asString(map.get("seo.googleSiteVerification")),
					bingSiteVerification: asString(map.get("seo.bingSiteVerification")),
					yandexSiteVerification: asString(map.get("seo.yandexSiteVerification")),
					facebookDomainVerification: asString(map.get("seo.facebookDomainVerification")),
					robotsDisallow: parseRobotsDisallow(map.get("seo.robotsDisallow")),
					...parseLocalSeoDraft(map),
				};
				setSeoDraft(state);
				setSeoSaved(state);
				setLoadError(null);
			} catch (error) {
				if (!cancelled) setLoadError(error instanceof Error ? error.message : "Failed to load SEO settings.");
			} finally {
				if (!cancelled) setLoading(false);
			}
		}
		void load();
		return () => {
			cancelled = true;
		};
	}, [reloadToken]);

	const isStoreDirty = STORE_FIELDS_TO_SAVE.some((f) => storeDraft[f] !== storeSaved[f]);
	const isSeoDirty = JSON.stringify(seoDraft) !== JSON.stringify(seoSaved);
	const isDirty = isStoreDirty || isSeoDirty;

	const titlePreview = useMemo(() => {
		const storeName = seoDraft.seoStoreName.trim() || storeDraft.siteName;
		return applyTitleTemplate(seoDraft.titleTemplate, {
			title: "iPhone 15 Pro Max 256GB",
			storeName,
			brandName: "Apple",
			categoryLabel: "Mobiles",
		});
	}, [seoDraft.seoStoreName, seoDraft.titleTemplate, storeDraft.siteName]);

	function setSeoField<K extends keyof SeoGlobalDraft>(field: K, value: SeoGlobalDraft[K]) {
		setSeoDraft((current) => ({ ...current, [field]: value }));
	}

	async function persist(key: string, value: unknown, group: string) {
		await apiFetch("/api/settings", {
			method: "PUT",
			json: { key, value, group },
		});
	}

	async function handleSave() {
		if (saving || !isDirty || loadError) return;
		setSaving(true);
		try {
			// 1. Save StoreSettings (branding, urls, contact, address, social, pixels)
			if (isStoreDirty) {
				const storePayload = Object.fromEntries(STORE_FIELDS_TO_SAVE.map((field) => [field, storeDraft[field]])) as Partial<StoreSettings>;
				const res = await fetch("/api/settings/store", {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(storePayload),
				});
				if (!res.ok) {
					const body = (await res.json().catch(() => ({}))) as { error?: string };
					throw new Error(body.error ?? `Save failed (${res.status})`);
				}
				const body = (await res.json()) as { settings: StoreSettings };
				onStoreSaved(body.settings);
			}

			// 2. Save Global SEO & Verifications
			if (isSeoDirty) {
				const disallowPaths = seoDraft.robotsDisallow
					.split("\n")
					.map((line) => line.trim())
					.filter(Boolean)
					.map((line) => (line.startsWith("/") ? line : `/${line}`));

				const [storedOgImageDefault] = seoDraft.ogImageDefault
					? await uploadGalleryImages([seoDraft.ogImageDefault], {
							subjectKind: "seo",
							subjectId: "default-og",
						})
					: [];

				const savedDraft: SeoGlobalDraft = {
					...seoDraft,
					ogImageDefault: storedOgImageDefault ?? null,
				};

				await Promise.all([
					persist("seo.storeName", seoDraft.seoStoreName.trim(), "seo"),
					persist("seo.titleTemplate", seoDraft.titleTemplate.trim(), "seo"),
					persist("seo.defaultDescription", seoDraft.defaultDescription.trim(), "seo"),
					persist("seo.ogImageDefault", savedDraft.ogImageDefault, "seo"),
					persist("seo.googleSiteVerification", seoDraft.googleSiteVerification.trim(), "seo"),
					persist("seo.bingSiteVerification", seoDraft.bingSiteVerification.trim(), "seo"),
					persist("seo.yandexSiteVerification", seoDraft.yandexSiteVerification.trim(), "seo"),
					persist("seo.facebookDomainVerification", seoDraft.facebookDomainVerification.trim(), "seo"),
					persist("seo.robotsDisallow", disallowPaths, "seo"),
					persist("seo.aiTrainingCrawlers", seoDraft.aiTrainingCrawlers, "seo"),
					// Street stays the store address line 1 (single source); only the parts JSON-LD needs separately live here.
					persist("seo.organization.address", { city: seoDraft.orgCity.trim(), region: seoDraft.orgRegion.trim(), postalCode: seoDraft.orgPostalCode.trim() }, "seo"),
					persist("seo.organization.geo", parseGeoDraft(seoDraft.orgLatitude, seoDraft.orgLongitude), "seo"),
					persist("seo.organization.businessType", seoDraft.businessType, "seo"),
					persist("seo.organization.priceRange", seoDraft.priceRange.trim(), "seo"),
				]);
				setSeoDraft(savedDraft);
				setSeoSaved(savedDraft);
			}

			toast.success("Store identity & SEO settings saved");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to save settings");
		} finally {
			setSaving(false);
		}
	}

	function handleDiscard() {
		for (const field of STORE_FIELDS_TO_SAVE) {
			setStoreField(field, storeSaved[field]);
		}
		setSeoDraft(seoSaved);
	}

	if (loading) {
		return <SettingsLoadingPanel />;
	}

	if (loadError) {
		return (
			<SettingsLoadErrorPanel
				message={loadError}
				onRetry={() => {
					setLoading(true);
					setReloadToken((token) => token + 1);
				}}
			/>
		);
	}

	const saveProps = {
		onSave: () => void handleSave(),
		onDiscard: handleDiscard,
		showDiscard: isDirty,
		saveLabel: saving ? "Saving…" : isDirty ? "Save Storefront & SEO" : "Saved",
		hint: isDirty ? "You have unsaved changes." : "Up to date — live search engines and feeds reflect these settings.",
	};

	return (
		<SettingsFormPanel header={canUpdate && isDirty ? <SettingsSaveHeader {...saveProps} /> : undefined} footer={canUpdate ? <SettingsSaveFooter {...saveProps} /> : undefined}>
			<div className="space-y-8">
				{/* 0. Link to the SEO health checklist (alerts + fix steps) */}
				<Link
					href="/settings/seo-health"
					className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-[var(--color-accent-200)] bg-[var(--color-accent-50)] px-4 py-3 transition-colors hover:bg-[var(--color-accent-100)]"
				>
					<span className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--color-accent-900)]">
						<ShieldCheck size={15} aria-hidden /> SEO health checklist
						<span className="font-normal text-[var(--color-ink-600)]">— see what&apos;s missing or broken, with step-by-step fixes.</span>
					</span>
					<span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--color-accent-700)]">
						Open <ArrowRight size={11} />
					</span>
				</Link>

				{/* 1. Search Engines, AI & Catalog Feeds Integration Hub */}
				<SeoFeedsHub effectiveSiteUrl={effectiveSiteUrl} />

				{/* 2. Storefront Identity & Canonical URLs */}
				<SeoStorefrontIdentitySection storeDraft={storeDraft} setStoreField={setStoreField} canUpdate={canUpdate} envFallbackStorefrontUrl={envFallbackStorefrontUrl} />

				{/* 3. Global SEO & OpenGraph Card Layout (2 Columns) */}
				<SeoMetadataDefaultsSection seoDraft={seoDraft} setSeoField={setSeoField} canUpdate={canUpdate} siteName={storeDraft.siteName} titlePreview={titlePreview} />

				{/* 4. Physical Location & Contact (Schema.org LocalBusiness) */}
				<SeoLocalBusinessSection storeDraft={storeDraft} setStoreField={setStoreField} canUpdate={canUpdate} />

				{/* 4b. Structured address, map pin & business type (LocalBusiness JSON-LD) */}
				<SeoLocalSeoSection seoDraft={seoDraft} setSeoField={setSeoField} canUpdate={canUpdate} />

				{/* 5. Social Profile Links & Marketing Tracking Pixels */}
				<SeoSocialPixelsSection storeDraft={storeDraft} setStoreField={setStoreField} canUpdate={canUpdate} />

				{/* 6. Multi-Platform Webmaster & Domain Verifications (2x2 Grid) */}
				<SeoVerificationsSection seoDraft={seoDraft} setSeoField={setSeoField} canUpdate={canUpdate} />

				{/* 7. Crawl Policy / Robots.txt Disallow Rules */}
				<SeoCrawlPolicySection seoDraft={seoDraft} setSeoField={setSeoField} canUpdate={canUpdate} />
			</div>
		</SettingsFormPanel>
	);
}
