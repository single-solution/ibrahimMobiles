"use client";

import { useState, useMemo, useEffect } from "react";
import { Check, Copy, Globe, RefreshCw, ArrowUpRight, ExternalLink } from "lucide-react";
import { Button } from "@store/ui";
import { applyTitleTemplate, type StoreSettings, STORE_SETTING_GROUPS } from "@store/shared";

import { apiFetch } from "@/lib/api";
import { storedImageFromSetting } from "@/lib/seo/useSeoSettings";
import { FormSection } from "@/components/forms/FormSection";
import { TextField } from "@/components/forms/TextField";
import { TextArea } from "@/components/forms/TextArea";
import { ImageUpload } from "@/components/shared/uploads/ImageUpload";
import { BrandImageUpload } from "@/components/shared/uploads/BrandImageUpload";
import { type GalleryImage, uploadGalleryImages } from "@/components/shared/uploads/imageStaging";
import { FormGrid, SettingsFormPanel, SettingsLoadingPanel, SettingsSaveFooter, SettingsSaveHeader } from "@/app/settings/_components/settingsWorkspaceUi";
import { useToast } from "@/components/ui/Toast";

interface AdminSettingRow {
	key: string;
	value: unknown;
}

interface SettingsListResponse {
	items: AdminSettingRow[];
}

interface SeoGlobalDraft {
	seoStoreName: string;
	titleTemplate: string;
	defaultDescription: string;
	ogImageDefault: GalleryImage | null;
	googleSiteVerification: string;
	bingSiteVerification: string;
	yandexSiteVerification: string;
	facebookDomainVerification: string;
	robotsDisallow: string;
}

const SEO_DEFAULTS: SeoGlobalDraft = {
	seoStoreName: "",
	titleTemplate: "{title} | {storeName}",
	defaultDescription: "",
	ogImageDefault: null,
	googleSiteVerification: "",
	bingSiteVerification: "",
	yandexSiteVerification: "",
	facebookDomainVerification: "",
	robotsDisallow: "/admin\n/account\n/checkout\n/cart",
};

function asString(value: unknown, fallback = ""): string {
	return typeof value === "string" ? value : fallback;
}

function parseRobotsDisallow(value: unknown): string {
	if (Array.isArray(value)) {
		return value.filter((x): x is string => typeof x === "string").join("\n");
	}
	return SEO_DEFAULTS.robotsDisallow;
}

interface SeoSettingsTabProps {
	draft: StoreSettings;
	saved: StoreSettings;
	setField<K extends keyof StoreSettings>(field: K, value: StoreSettings[K]): void;
	onSaved(settings: StoreSettings): void;
	canUpdate: boolean;
	envFallbackStorefrontUrl?: string;
}

const STORE_FIELDS_TO_SAVE: ReadonlyArray<keyof StoreSettings> = [
	...STORE_SETTING_GROUPS.urls,
	...STORE_SETTING_GROUPS.branding,
	...STORE_SETTING_GROUPS.contact,
	...STORE_SETTING_GROUPS.address,
	...STORE_SETTING_GROUPS.social,
	...STORE_SETTING_GROUPS.marketing,
];

export function SeoSettingsTab({
	draft: storeDraft,
	saved: storeSaved,
	setField: setStoreField,
	onSaved: onStoreSaved,
	canUpdate,
	envFallbackStorefrontUrl = "https://www.ibrahimmobilestore.com",
}: SeoSettingsTabProps) {
	const toast = useToast();
	const [seoDraft, setSeoDraft] = useState<SeoGlobalDraft>(SEO_DEFAULTS);
	const [seoSaved, setSeoSaved] = useState<SeoGlobalDraft>(SEO_DEFAULTS);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [reconciling, setReconciling] = useState(false);
	const [copiedKey, setCopiedKey] = useState<string | null>(null);

	const effectiveSiteUrl = (storeDraft.publicSiteUrl?.trim() || envFallbackStorefrontUrl).replace(/\/$/, "");

	const endpoints = useMemo(
		() => [
			{
				id: "sitemap",
				label: "Sitemap (Google & Bing)",
				url: `${effectiveSiteUrl}/sitemap.xml`,
				type: "XML Sitemap",
				desc: "Submit to Google Search Console & Bing Webmaster Tools for automated discovery.",
				badge: "Search Engines",
			},
			{
				id: "llms",
				label: "AI Context Index (llms.txt)",
				url: `${effectiveSiteUrl}/llms.txt`,
				type: "Markdown Standard",
				desc: "Consumed by ChatGPT, Gemini, Claude, and Perplexity for store facts & policies.",
				badge: "AI Engines",
			},
			{
				id: "llms-full",
				label: "AI Full Product Index",
				url: `${effectiveSiteUrl}/llms-full.txt`,
				type: "Full Catalog Markdown",
				desc: "Detailed phone grades and live PKR prices for AI conversational agents.",
				badge: "AI Engines",
			},
			{
				id: "google-feed",
				label: "Google Shopping Feed",
				url: `${effectiveSiteUrl}/api/feeds/merchant?format=xml`,
				type: "Google Merchant XML",
				desc: "Paste in Google Merchant Center > Data Feeds (Daily Scheduled Fetch).",
				badge: "Google Shopping",
			},
			{
				id: "meta-feed",
				label: "Meta (FB / IG) & TikTok Feed",
				url: `${effectiveSiteUrl}/api/feeds/merchant?format=csv`,
				type: "Commerce CSV",
				desc: "Scheduled data feed for Facebook Commerce Manager and TikTok Catalog.",
				badge: "Social Shopping",
			},
			{
				id: "robots",
				label: "Robots Crawl Policy",
				url: `${effectiveSiteUrl}/robots.txt`,
				type: "Robots.txt",
				desc: "Grants index access to 25+ AI bots and search engines while securing admin routes.",
				badge: "Crawlers",
			},
		],
		[effectiveSiteUrl],
	);

	function copyToClipboard(text: string, id: string) {
		void navigator.clipboard.writeText(text);
		setCopiedKey(id);
		toast.success("URL copied to clipboard");
		setTimeout(() => setCopiedKey(null), 2500);
	}

	async function handleReconcileSeo() {
		if (reconciling) return;
		setReconciling(true);
		try {
			const result = await apiFetch<{
				ok: boolean;
				updated: number;
				indexable: number;
				deindexed: number;
			}>("/api/seo/reconcile", { method: "POST" });
			toast.success(`SEO Reconciled: ${result.indexable} active surfaces indexed (${result.updated} checked).`);
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to run SEO reconciliation");
		} finally {
			setReconciling(false);
		}
	}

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
					defaultDescription: asString(map.get("seo.defaultDescription"), storeDraft.siteTagline),
					ogImageDefault: storedImageFromSetting(map.get("seo.ogImageDefault")),
					googleSiteVerification: asString(map.get("seo.googleSiteVerification")),
					bingSiteVerification: asString(map.get("seo.bingSiteVerification")),
					yandexSiteVerification: asString(map.get("seo.yandexSiteVerification")),
					facebookDomainVerification: asString(map.get("seo.facebookDomainVerification")),
					robotsDisallow: parseRobotsDisallow(map.get("seo.robotsDisallow")),
				};
				setSeoDraft(state);
				setSeoSaved(state);
			} catch (error) {
				toast.danger(error instanceof Error ? error.message : "Failed to load SEO settings");
			} finally {
				if (!cancelled) setLoading(false);
			}
		}
		void load();
		return () => {
			cancelled = true;
		};
	}, [storeDraft.siteTagline, toast]);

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
		if (saving || !isDirty) return;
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

	const saveProps = {
		onSave: () => void handleSave(),
		onDiscard: handleDiscard,
		showDiscard: isDirty,
		saveLabel: saving ? "Saving…" : isDirty ? "Save Storefront & SEO" : "Saved",
		hint: isDirty ? "You have unsaved changes." : "Up to date — live search engines and feeds reflect these settings.",
	};

	return (
		<SettingsFormPanel
			header={canUpdate && isDirty ? <SettingsSaveHeader {...saveProps} /> : undefined}
			footer={canUpdate ? <SettingsSaveFooter {...saveProps} /> : undefined}
		>
			<div className="space-y-8">
				{/* 1. Search Engines, AI & Catalog Feeds Integration Hub */}
				<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-canvas)] p-5 shadow-sm">
					<div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--color-ink-100)] pb-4">
						<div>
							<div className="flex items-center gap-2">
								<Globe className="h-5 w-5 text-emerald-600" />
								<h3 className="text-base font-bold text-[var(--color-ink-900)]">Search Engines, AI & Feeds Hub</h3>
							</div>
							<p className="mt-1 text-xs text-[var(--color-ink-500)]">
								Live endpoints generated by your store for Google Search, Bing, ChatGPT, Gemini, Google Shopping, Facebook, and TikTok.
							</p>
						</div>
						<Button
							type="button"
							variant="secondary"
							size="sm"
							isLoading={reconciling}
							onClick={() => void handleReconcileSeo()}
							className="flex items-center gap-1.5"
						>
							<RefreshCw className={reconciling ? "animate-spin" : ""} size={14} />
							<span>Run SEO Reconcile Now</span>
						</Button>
					</div>

					<div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{endpoints.map((ep) => (
							<div
								key={ep.id}
								className="flex flex-col justify-between rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/40 p-3.5 transition-colors hover:border-[var(--color-ink-300)]"
							>
								<div>
									<div className="flex items-center justify-between gap-1">
										<span className="text-xs font-bold text-[var(--color-ink-900)]">{ep.label}</span>
										<span className="rounded bg-[var(--color-ink-100)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-ink-600)]">
											{ep.badge}
										</span>
									</div>
									<p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--color-ink-500)]">{ep.desc}</p>
								</div>
								<div className="mt-3 flex items-center justify-between gap-1 border-t border-[var(--color-ink-100)]/60 pt-2">
									<span className="truncate text-[11px] font-mono text-[var(--color-ink-600)]" title={ep.url}>
										{ep.url.replace(effectiveSiteUrl, "")}
									</span>
									<div className="flex shrink-0 items-center gap-1">
										<button
											type="button"
											onClick={() => copyToClipboard(ep.url, ep.id)}
											className="rounded p-1 text-[var(--color-ink-600)] hover:bg-[var(--color-canvas)] hover:text-[var(--color-ink-900)]"
											title="Copy Full URL"
										>
											{copiedKey === ep.id ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
										</button>
										<a
											href={ep.url}
											target="_blank"
											rel="noopener noreferrer"
											className="rounded p-1 text-[var(--color-ink-600)] hover:bg-[var(--color-canvas)] hover:text-[var(--color-ink-900)]"
											title="Open in new tab"
										>
											<ArrowUpRight size={14} />
										</a>
									</div>
								</div>
							</div>
						))}
					</div>

					{/* Setup instructions box */}
					<div className="mt-4 rounded-[var(--radius-md)] bg-emerald-50/70 p-4 text-xs text-emerald-950 dark:bg-emerald-950/20 dark:text-emerald-200">
						<p className="font-semibold text-emerald-900 dark:text-emerald-100">🚀 Quick Setup Checklist for Client & Store Managers:</p>
						<ol className="mt-2.5 list-decimal space-y-1.5 pl-4 text-[11px] leading-relaxed">
							<li>
								<strong>Google Search Console:</strong> Add domain, verify with token below, then submit sitemap: <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/40">{effectiveSiteUrl}/sitemap.xml</code>.
							</li>
							<li>
								<strong>Bing Webmaster Tools:</strong> Sign in at bing.com/webmasters, click &quot;Import from Google Search Console&quot;, and verify with Bing token below.
							</li>
							<li>
								<strong>Google Shopping (Merchant Center):</strong> Create Scheduled Feed pointing to <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/40">{effectiveSiteUrl}/api/feeds/merchant?format=xml</code>.
							</li>
							<li>
								<strong>Facebook / Instagram / TikTok Shop:</strong> Add Data Feed URL <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/40">{effectiveSiteUrl}/api/feeds/merchant?format=csv</code> in Meta Commerce &amp; TikTok Catalog.
							</li>
							<li>
								<strong>ChatGPT, Gemini &amp; AI Engines:</strong> Automatically read <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/40">{effectiveSiteUrl}/llms.txt</code> to ground store knowledge, warranty, and pricing.
							</li>
						</ol>
					</div>
				</div>

				{/* 2. Storefront Identity & Canonical URLs */}
				<FormSection
					title="Storefront Identity & Brand"
					description="Site name, tagline, public domain URL, and brand logos used across the storefront, schema, and page headers."
				>
					<FormGrid>
						<TextField
							label="Site name"
							value={storeDraft.siteName}
							onChange={(event) => setStoreField("siteName", event.target.value)}
							placeholder="e.g. Ibrahim Mobile Store"
							hint="Appears in header, footer, page titles, and structured schema."
							disabled={!canUpdate}
						/>
						<TextField
							label="Public storefront URL"
							value={storeDraft.publicSiteUrl}
							onChange={(event) => setStoreField("publicSiteUrl", event.target.value)}
							placeholder={envFallbackStorefrontUrl}
							hint="Canonical base for sitemaps, OpenGraph links, and feeds."
							disabled={!canUpdate}
						/>
					</FormGrid>

					<TextArea
						label="Site tagline"
						rows={2}
						value={storeDraft.siteTagline}
						onChange={(event) => setStoreField("siteTagline", event.target.value)}
						placeholder="One-liner explaining what your store sells (e.g. Preowned Mobiles & Gadgets in Pakistan)."
						disabled={!canUpdate}
					/>

					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
						<BrandImageUpload
							label="Logo (Light surface)"
							hint="Top header & login page."
							value={storeDraft.brandLogoLight}
							onChange={(val) => setStoreField("brandLogoLight", val)}
							previewTone="light"
							subjectKind="brand-logo-light"
							disabled={!canUpdate}
						/>
						<BrandImageUpload
							label="Logo (Dark surface)"
							hint="Footer & dark headers."
							value={storeDraft.brandLogoDark}
							onChange={(val) => setStoreField("brandLogoDark", val)}
							previewTone="dark"
							subjectKind="brand-logo-dark"
							disabled={!canUpdate}
						/>
						<BrandImageUpload
							label="Favicon (Light theme)"
							hint="Browser tab for light themes."
							value={storeDraft.brandFaviconLight}
							onChange={(val) => setStoreField("brandFaviconLight", val)}
							previewTone="light"
							subjectKind="brand-favicon-light"
							disabled={!canUpdate}
						/>
						<BrandImageUpload
							label="Favicon (Dark theme)"
							hint="Browser tab for dark themes."
							value={storeDraft.brandFaviconDark}
							onChange={(val) => setStoreField("brandFaviconDark", val)}
							previewTone="dark"
							subjectKind="brand-favicon-dark"
							disabled={!canUpdate}
						/>
					</div>
				</FormSection>

				{/* 3. Global SEO & OpenGraph Card Layout (2 Columns) */}
				<FormSection title="Metadata & Social Sharing Defaults" description="Default titles, descriptions, and share images used when a page has no custom override.">
					<div className="grid gap-6 lg:grid-cols-12">
						{/* Left column: Text fields (7 cols) */}
						<div className="space-y-4 lg:col-span-7">
							<FormGrid>
								<TextField
									label="SEO store name override"
									value={seoDraft.seoStoreName}
									onChange={(event) => setSeoField("seoStoreName", event.target.value)}
									placeholder={storeDraft.siteName}
									hint="Blank uses the site name from Store identity above."
									disabled={!canUpdate}
								/>
								<TextField
									label="Title template"
									value={seoDraft.titleTemplate}
									onChange={(event) => setSeoField("titleTemplate", event.target.value)}
									placeholder="{title} | {storeName}"
									hint="{title}, {storeName}, {brandName}, {categoryLabel}"
									disabled={!canUpdate}
								/>
							</FormGrid>

							<div className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/60 px-3.5 py-2.5 text-xs text-[var(--color-ink-700)]">
								<span className="font-semibold text-[var(--color-ink-500)]">Title Preview:</span>{" "}
								<span className="font-medium text-[var(--color-ink-900)]">{titlePreview}</span>
							</div>

							<TextArea
								label="Default meta description"
								value={seoDraft.defaultDescription}
								onChange={(event) => setSeoField("defaultDescription", event.target.value)}
								rows={3}
								placeholder="One or two sentences shown in search results when a page doesn't define its own description."
								hint="Target 150–160 characters for optimal Google and AI snippet display."
								disabled={!canUpdate}
							/>
						</div>

						{/* Right column: Default OG Image in compact 16:9 box (5 cols) */}
						<div className="lg:col-span-5">
							<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/30 p-4">
								<div className="mb-2.5 flex items-center justify-between">
									<p className="text-xs font-bold uppercase tracking-wider text-[var(--color-ink-700)]">Default OG Share Image</p>
									<span className="text-[11px] font-semibold text-[var(--color-ink-400)]">1200 × 630 px</span>
								</div>
								<div className="max-w-full">
									<ImageUpload
										value={seoDraft.ogImageDefault}
										onChange={(image) => setSeoField("ogImageDefault", image)}
										aspect="wide"
										altTextBase="Site OG Image"
										hint="Shown on WhatsApp, Facebook, Twitter, and LinkedIn link cards."
									/>
								</div>
							</div>
						</div>
					</div>
				</FormSection>

				{/* 4. Physical Location & Contact (Schema.org LocalBusiness) */}
				<FormSection
					title="Physical Location & Contact (LocalBusiness Schema)"
					description="Support phone, WhatsApp, and physical outlet address printed on the storefront footer, PDPs, and emitted as Google LocalBusiness structured data."
				>
					<div className="space-y-4">
						<FormGrid>
							<TextField
								label="Sales & support phone"
								value={storeDraft.supportPhone}
								onChange={(event) => setStoreField("supportPhone", event.target.value)}
								placeholder="+92 311 4512735"
								inputMode="tel"
								autoComplete="tel"
								disabled={!canUpdate}
							/>
							<TextField
								label="Customer WhatsApp"
								value={storeDraft.whatsappNumber}
								onChange={(event) => setStoreField("whatsappNumber", event.target.value)}
								placeholder="+92 311 4512735"
								hint="Used for click-to-chat links across the storefront."
								disabled={!canUpdate}
							/>
						</FormGrid>

						<FormGrid>
							<TextField
								label="Support email"
								type="email"
								value={storeDraft.supportEmail}
								onChange={(event) => setStoreField("supportEmail", event.target.value)}
								placeholder="info@ibrahim-mobiles.com"
								inputMode="email"
								autoComplete="email"
								disabled={!canUpdate}
							/>
							<TextField
								label="Landline phone (Optional)"
								value={storeDraft.supportLandline}
								onChange={(event) => setStoreField("supportLandline", event.target.value)}
								placeholder="+92 42 37240000"
								disabled={!canUpdate}
							/>
						</FormGrid>

						<FormGrid>
							<TextField
								label="Store address (Street & shop number)"
								value={storeDraft.storeAddressLine1}
								onChange={(event) => setStoreField("storeAddressLine1", event.target.value)}
								placeholder="Shop no LG 42 Lower Ground, Hall Road"
								autoComplete="address-line1"
								disabled={!canUpdate}
							/>
							<TextField
								label="Store address (City, province, postal code)"
								value={storeDraft.storeAddressLine2}
								onChange={(event) => setStoreField("storeAddressLine2", event.target.value)}
								placeholder="Garhi Shahu, Lahore, 54000, Pakistan"
								autoComplete="address-line2"
								disabled={!canUpdate}
							/>
						</FormGrid>

						<TextField
							label="Store opening hours"
							value={storeDraft.storeHours}
							onChange={(event) => setStoreField("storeHours", event.target.value)}
							placeholder="Mon–Sat · 11:00 AM – 10:00 PM (PKT)"
							hint="Shown in the footer, contact section, and parsed for Schema openingHours."
							disabled={!canUpdate}
						/>
					</div>
				</FormSection>

				{/* 5. Social Profile Links & Marketing Tracking Pixels */}
				<FormSection
					title="Social Profiles & Tracking Pixels"
					description="Social profiles shown across the storefront footer/chat and tracking pixels injected for ad attribution (Meta, Google, TikTok)."
				>
					<div className="space-y-4">
						<FormGrid>
							<TextField
								label="Facebook page URL"
								value={storeDraft.socialFacebook}
								onChange={(event) => setStoreField("socialFacebook", event.target.value)}
								placeholder="https://facebook.com/ibrahimmobiles"
								disabled={!canUpdate}
							/>
							<TextField
								label="Instagram profile URL"
								value={storeDraft.socialInstagram}
								onChange={(event) => setStoreField("socialInstagram", event.target.value)}
								placeholder="https://instagram.com/ibrahimmobiles"
								disabled={!canUpdate}
							/>
						</FormGrid>

						<FormGrid>
							<TextField
								label="TikTok profile URL"
								value={storeDraft.socialTiktok}
								onChange={(event) => setStoreField("socialTiktok", event.target.value)}
								placeholder="https://tiktok.com/@ibrahimmobiles"
								disabled={!canUpdate}
							/>
							<TextField
								label="YouTube channel URL"
								value={storeDraft.socialYoutube}
								onChange={(event) => setStoreField("socialYoutube", event.target.value)}
								placeholder="https://youtube.com/@ibrahimmobiles"
								disabled={!canUpdate}
							/>
						</FormGrid>

						<TextField
							label="Google Maps store link"
							value={storeDraft.socialGoogleMaps}
							onChange={(event) => setStoreField("socialGoogleMaps", event.target.value)}
							placeholder="https://maps.google.com/?q=..."
							hint="Linked in the footer and local business contact blocks."
							disabled={!canUpdate}
						/>

						<div className="border-t border-[var(--color-ink-100)] pt-4">
							<p className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--color-ink-700)]">Marketing & Attribution Pixels</p>
							<div className="grid gap-4 sm:grid-cols-2">
								<TextField
									label="Meta (Facebook) Pixel ID"
									value={storeDraft.metaPixelId}
									onChange={(event) => setStoreField("metaPixelId", event.target.value)}
									placeholder="e.g. 123456789012345"
									hint="Numeric ID from Meta Events Manager."
									disabled={!canUpdate}
								/>
								<TextField
									label="TikTok Pixel ID"
									value={storeDraft.tiktokPixelId}
									onChange={(event) => setStoreField("tiktokPixelId", event.target.value)}
									placeholder="e.g. CXXXXXXXXXXXXXXXXX"
									hint="From TikTok Ads Manager."
									disabled={!canUpdate}
								/>
								<TextField
									label="Google Analytics 4 (GA4) ID"
									value={storeDraft.googleAnalyticsId}
									onChange={(event) => setStoreField("googleAnalyticsId", event.target.value)}
									placeholder="e.g. G-XXXXXXXXXX"
									disabled={!canUpdate}
								/>
								<TextField
									label="Google Tag Manager (GTM) ID"
									value={storeDraft.googleTagManagerId}
									onChange={(event) => setStoreField("googleTagManagerId", event.target.value)}
									placeholder="e.g. GTM-XXXXXXX"
									disabled={!canUpdate}
								/>
							</div>
						</div>
					</div>
				</FormSection>

				{/* 6. Multi-Platform Webmaster & Domain Verifications (2x2 Grid) */}
				<FormSection
					title="Search Engine & Domain Verifications"
					description="Verification tokens for search consoles and social advertising platforms. These emit meta verification tags in your storefront HTML."
				>
					<div className="grid gap-4 sm:grid-cols-2">
						<TextField
							label="Google Search Console verification"
							value={seoDraft.googleSiteVerification}
							onChange={(event) => setSeoField("googleSiteVerification", event.target.value)}
							placeholder="google-site-verification token"
							disabled={!canUpdate}
						/>
						<TextField
							label="Bing / Yahoo / Copilot (msvalidate.01)"
							value={seoDraft.bingSiteVerification}
							onChange={(event) => setSeoField("bingSiteVerification", event.target.value)}
							placeholder="Bing Webmaster verification token"
							disabled={!canUpdate}
						/>
						<TextField
							label="Yandex Webmaster verification"
							value={seoDraft.yandexSiteVerification}
							onChange={(event) => setSeoField("yandexSiteVerification", event.target.value)}
							placeholder="Yandex verification token"
							disabled={!canUpdate}
						/>
						<TextField
							label="Facebook / Meta domain verification"
							value={seoDraft.facebookDomainVerification}
							onChange={(event) => setSeoField("facebookDomainVerification", event.target.value)}
							placeholder="Meta domain verification token"
							disabled={!canUpdate}
						/>
					</div>
				</FormSection>

				{/* 7. Crawl Policy / Robots.txt Disallow Rules */}
				<FormSection
					title="Crawl Policy (robots.txt)"
					description="Paths to block from public search engine crawlers. Route handlers under /api/ are always blocked automatically."
				>
					<TextArea
						label="Disallow paths (one per line)"
						value={seoDraft.robotsDisallow}
						onChange={(event) => setSeoField("robotsDisallow", event.target.value)}
						rows={4}
						placeholder="/admin&#10;/account&#10;/checkout&#10;/cart"
						hint="Each line becomes a Disallow rule in robots.txt. All major AI search bots are permitted by default."
						disabled={!canUpdate}
					/>
				</FormSection>
			</div>
		</SettingsFormPanel>
	);
}
