"use client";

import { useState, useMemo, useEffect } from "react";
import { Check, Copy, Globe, RefreshCw, ArrowUpRight, Share2, ShieldCheck, Building2, Terminal } from "lucide-react";
import { Button } from "@store/ui";

import { applyTitleTemplate } from "@store/shared";

import { apiFetch } from "@/lib/api";
import { storedImageFromSetting } from "@/lib/seo/useSeoSettings";
import { FormSection } from "@/components/forms/FormSection";
import { TextField } from "@/components/forms/TextField";
import { TextArea } from "@/components/forms/TextArea";
import { ImageUpload } from "@/components/shared/uploads/ImageUpload";
import { type GalleryImage, uploadGalleryImages } from "@/components/shared/uploads/imageStaging";
import { FormGrid, SettingsFormPanel, SettingsLoadingPanel, SettingsSaveFooter } from "@/app/settings/_components/settingsWorkspaceUi";
import { useToast } from "@/components/ui/Toast";
import { useStoreSettings } from "@/lib/storeSettingsContext";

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
	organizationLegalName: string;
	organizationPhone: string;
	organizationEmail: string;
	organizationStreet: string;
	organizationCity: string;
	organizationRegion: string;
	organizationPostalCode: string;
	organizationCountry: string;
	organizationSameAs: string;
}

const DEFAULTS: SeoGlobalDraft = {
	seoStoreName: "",
	titleTemplate: "{title} | {storeName}",
	defaultDescription: "",
	ogImageDefault: null,
	googleSiteVerification: "",
	bingSiteVerification: "",
	yandexSiteVerification: "",
	facebookDomainVerification: "",
	robotsDisallow: "/admin\n/account\n/checkout\n/cart",
	organizationLegalName: "",
	organizationPhone: "",
	organizationEmail: "",
	organizationStreet: "",
	organizationCity: "",
	organizationRegion: "",
	organizationPostalCode: "",
	organizationCountry: "PK",
	organizationSameAs: "",
};

function asString(value: unknown, fallback = ""): string {
	return typeof value === "string" ? value : fallback;
}

function parseAddress(value: unknown): {
	street: string;
	city: string;
	region: string;
	postalCode: string;
	country: string;
} {
	if (!value || typeof value !== "object") {
		return { street: "", city: "", region: "", postalCode: "", country: "PK" };
	}
	const v = value as Record<string, unknown>;
	return {
		street: asString(v.street),
		city: asString(v.city),
		region: asString(v.region),
		postalCode: asString(v.postalCode),
		country: asString(v.country, "PK"),
	};
}

function parseRobotsDisallow(value: unknown): string {
	if (Array.isArray(value)) {
		return value.filter((x): x is string => typeof x === "string").join("\n");
	}
	return DEFAULTS.robotsDisallow;
}

function parseSameAs(value: unknown): string {
	if (Array.isArray(value)) {
		return value.filter((x): x is string => typeof x === "string").join("\n");
	}
	return "";
}

export function SeoSettingsTab({ readOnly = false }: { readOnly?: boolean }) {
	const toast = useToast();
	const store = useStoreSettings();
	const [draft, setDraft] = useState<SeoGlobalDraft>(DEFAULTS);
	const [saved, setSaved] = useState<SeoGlobalDraft>(DEFAULTS);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [reconciling, setReconciling] = useState(false);
	const [copiedKey, setCopiedKey] = useState<string | null>(null);

	const siteUrl = (store.publicSiteUrl?.trim() || "https://www.ibrahimmobilestore.com").replace(/\/$/, "");

	const endpoints = useMemo(
		() => [
			{
				id: "sitemap",
				label: "Sitemap (Google & Bing)",
				url: `${siteUrl}/sitemap.xml`,
				type: "XML Sitemap",
				desc: "Submit to Google Search Console & Bing Webmaster Tools for automated discovery.",
				badge: "Search Engines",
			},
			{
				id: "llms",
				label: "AI Context Index (llms.txt)",
				url: `${siteUrl}/llms.txt`,
				type: "Markdown Standard",
				desc: "Consumed by ChatGPT, Gemini, Claude, and Perplexity for store facts & policies.",
				badge: "AI Engines",
			},
			{
				id: "llms-full",
				label: "AI Full Product Index",
				url: `${siteUrl}/llms-full.txt`,
				type: "Full Catalog Markdown",
				desc: "Detailed phone grades and live PKR prices for AI conversational agents.",
				badge: "AI Engines",
			},
			{
				id: "google-feed",
				label: "Google Shopping Feed",
				url: `${siteUrl}/api/feeds/merchant?format=xml`,
				type: "Google Merchant XML",
				desc: "Paste in Google Merchant Center > Data Feeds (Daily Scheduled Fetch).",
				badge: "Google Shopping",
			},
			{
				id: "meta-feed",
				label: "Meta (FB / IG) & TikTok Feed",
				url: `${siteUrl}/api/feeds/merchant?format=csv`,
				type: "Commerce CSV",
				desc: "Scheduled data feed for Facebook Commerce Manager and TikTok Catalog.",
				badge: "Social Shopping",
			},
			{
				id: "robots",
				label: "Robots Crawl Policy",
				url: `${siteUrl}/robots.txt`,
				type: "Robots.txt",
				desc: "Grants index access to 25+ AI bots and search engines while securing admin routes.",
				badge: "Crawlers",
			},
		],
		[siteUrl],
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
				const [seoRes, brandingRes] = await Promise.all([
					apiFetch<SettingsListResponse>("/api/settings?group=seo"),
					apiFetch<SettingsListResponse>("/api/settings?group=branding"),
				]);
				if (cancelled) return;
				const map = new Map([...seoRes.items.map((row) => [row.key, row.value] as const), ...brandingRes.items.map((row) => [row.key, row.value] as const)]);
				const addr = parseAddress(map.get("seo.organization.address"));
				const state: SeoGlobalDraft = {
					seoStoreName: asString(map.get("seo.storeName")),
					titleTemplate: asString(map.get("seo.titleTemplate"), DEFAULTS.titleTemplate),
					defaultDescription: asString(map.get("seo.defaultDescription"), store.siteTagline),
					ogImageDefault: storedImageFromSetting(map.get("seo.ogImageDefault")),
					googleSiteVerification: asString(map.get("seo.googleSiteVerification")),
					bingSiteVerification: asString(map.get("seo.bingSiteVerification")),
					yandexSiteVerification: asString(map.get("seo.yandexSiteVerification")),
					facebookDomainVerification: asString(map.get("seo.facebookDomainVerification")),
					robotsDisallow: parseRobotsDisallow(map.get("seo.robotsDisallow")),
					organizationLegalName: asString(map.get("seo.organization.legalName")),
					organizationPhone: asString(map.get("seo.organization.contactPhone")),
					organizationEmail: asString(map.get("seo.organization.contactEmail")),
					organizationStreet: addr.street,
					organizationCity: addr.city,
					organizationRegion: addr.region,
					organizationPostalCode: addr.postalCode,
					organizationCountry: addr.country,
					organizationSameAs: parseSameAs(map.get("seo.organization.sameAs")),
				};
				setDraft(state);
				setSaved(state);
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
	}, [store.siteTagline, toast]);

	const isDirty = JSON.stringify(draft) !== JSON.stringify(saved);

	const titlePreview = useMemo(() => {
		const storeName = draft.seoStoreName.trim() || store.siteName;
		return applyTitleTemplate(draft.titleTemplate, {
			title: "iPhone 15 Pro Max 256GB",
			storeName,
			brandName: "Apple",
			categoryLabel: "Mobiles",
		});
	}, [draft.seoStoreName, draft.titleTemplate, store.siteName]);

	function setField<K extends keyof SeoGlobalDraft>(field: K, value: SeoGlobalDraft[K]) {
		setDraft((current) => ({ ...current, [field]: value }));
	}

	async function persist(key: string, value: unknown, group: string) {
		await apiFetch("/api/settings", {
			method: "PUT",
			json: { key, value, group },
		});
	}

	async function handleSave() {
		if (saving) return;
		setSaving(true);
		try {
			const disallowPaths = draft.robotsDisallow
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean)
				.map((line) => (line.startsWith("/") ? line : `/${line}`));
			const sameAs = draft.organizationSameAs
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean);
			const [storedOgImageDefault] = draft.ogImageDefault
				? await uploadGalleryImages([draft.ogImageDefault], {
						subjectKind: "seo",
						subjectId: "default-og",
					})
				: [];
			const savedDraft: SeoGlobalDraft = {
				...draft,
				ogImageDefault: storedOgImageDefault ?? null,
			};

			await Promise.all([
				persist("seo.storeName", draft.seoStoreName.trim(), "seo"),
				persist("seo.titleTemplate", draft.titleTemplate.trim(), "seo"),
				persist("seo.defaultDescription", draft.defaultDescription.trim(), "seo"),
				persist("seo.ogImageDefault", savedDraft.ogImageDefault, "seo"),
				persist("seo.googleSiteVerification", draft.googleSiteVerification.trim(), "seo"),
				persist("seo.bingSiteVerification", draft.bingSiteVerification.trim(), "seo"),
				persist("seo.yandexSiteVerification", draft.yandexSiteVerification.trim(), "seo"),
				persist("seo.facebookDomainVerification", draft.facebookDomainVerification.trim(), "seo"),
				persist("seo.robotsDisallow", disallowPaths, "seo"),
				persist("seo.organization.legalName", draft.organizationLegalName.trim(), "seo"),
				persist("seo.organization.contactPhone", draft.organizationPhone.trim(), "seo"),
				persist("seo.organization.contactEmail", draft.organizationEmail.trim(), "seo"),
				persist(
					"seo.organization.address",
					{
						street: draft.organizationStreet.trim(),
						city: draft.organizationCity.trim(),
						region: draft.organizationRegion.trim(),
						postalCode: draft.organizationPostalCode.trim(),
						country: draft.organizationCountry.trim() || "PK",
					},
					"seo",
				),
				persist("seo.organization.sameAs", sameAs, "seo"),
			]);
			setDraft(savedDraft);
			setSaved(savedDraft);
			toast.success("SEO settings saved");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to save SEO settings");
		} finally {
			setSaving(false);
		}
	}

	if (loading) {
		return <SettingsLoadingPanel />;
	}

	return (
		<SettingsFormPanel
			footer={
				!readOnly ? (
					<SettingsSaveFooter
						onSave={() => void handleSave()}
						onDiscard={() => setDraft(saved)}
						showDiscard={isDirty}
						saveLabel={saving ? "Saving…" : isDirty ? "Save SEO settings" : "Saved"}
						hint={isDirty ? "You have unsaved SEO changes." : "Up to date — search and social previews update after save."}
					/>
				) : undefined
			}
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
										{ep.url.replace(siteUrl, "")}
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
								<strong>Google Search Console:</strong> Add domain, verify with token below, then submit sitemap: <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/40">{siteUrl}/sitemap.xml</code>.
							</li>
							<li>
								<strong>Bing Webmaster Tools:</strong> Sign in at bing.com/webmasters, click &quot;Import from Google Search Console&quot;, and verify with Bing token below.
							</li>
							<li>
								<strong>Google Shopping (Merchant Center):</strong> Create Scheduled Feed pointing to <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/40">{siteUrl}/api/feeds/merchant?format=xml</code>.
							</li>
							<li>
								<strong>Facebook / Instagram / TikTok Shop:</strong> Add Data Feed URL <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/40">{siteUrl}/api/feeds/merchant?format=csv</code> in Meta Commerce &amp; TikTok Catalog.
							</li>
							<li>
								<strong>ChatGPT, Gemini &amp; AI Engines:</strong> Automatically read <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/40">{siteUrl}/llms.txt</code> to ground store knowledge, warranty, and pricing.
							</li>
						</ol>
					</div>
				</div>

				{/* 2. Global SEO & OpenGraph Card Layout (2 Columns) */}
				<FormSection title="Metadata & Social Sharing" description="Default titles, descriptions, and share images used when a page has no custom override.">
					<div className="grid gap-6 lg:grid-cols-12">
						{/* Left column: Text fields (7 cols) */}
						<div className="space-y-4 lg:col-span-7">
							<FormGrid>
								<TextField
									label="SEO store name"
									value={draft.seoStoreName}
									onChange={(event) => setField("seoStoreName", event.target.value)}
									placeholder={store.siteName}
									hint="Blank uses site name from Store settings."
									disabled={readOnly}
								/>
								<TextField
									label="Title template"
									value={draft.titleTemplate}
									onChange={(event) => setField("titleTemplate", event.target.value)}
									placeholder="{title} | {storeName}"
									hint="{title}, {storeName}, {brandName}, {categoryLabel}"
									disabled={readOnly}
								/>
							</FormGrid>

							<div className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/60 px-3.5 py-2.5 text-xs text-[var(--color-ink-700)]">
								<span className="font-semibold text-[var(--color-ink-500)]">Title Preview:</span>{" "}
								<span className="font-medium text-[var(--color-ink-900)]">{titlePreview}</span>
							</div>

							<TextArea
								label="Default meta description"
								value={draft.defaultDescription}
								onChange={(event) => setField("defaultDescription", event.target.value)}
								rows={3}
								placeholder="One or two sentences shown in search results when a page doesn't define its own description."
								hint="Target 150–160 characters for optimal Google and AI snippet display."
								disabled={readOnly}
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
										value={draft.ogImageDefault}
										onChange={(image) => setField("ogImageDefault", image)}
										aspect="wide"
										altTextBase="Site OG Image"
										hint="Shown on WhatsApp, Facebook, Twitter, and LinkedIn link cards."
									/>
								</div>
							</div>
						</div>
					</div>
				</FormSection>

				{/* 3. Multi-Platform Webmaster & Domain Verifications (2x2 Grid) */}
				<FormSection
					title="Search Engine & Platform Verifications"
					description="Verification tokens for search consoles and social advertising platforms. These emit meta verification tags in your storefront HTML."
				>
					<div className="grid gap-4 sm:grid-cols-2">
						<TextField
							label="Google Search Console verification"
							value={draft.googleSiteVerification}
							onChange={(event) => setField("googleSiteVerification", event.target.value)}
							placeholder="google-site-verification token"
							disabled={readOnly}
						/>
						<TextField
							label="Bing / Yahoo / Copilot (msvalidate.01)"
							value={draft.bingSiteVerification}
							onChange={(event) => setField("bingSiteVerification", event.target.value)}
							placeholder="Bing Webmaster verification token"
							disabled={readOnly}
						/>
						<TextField
							label="Yandex Webmaster verification"
							value={draft.yandexSiteVerification}
							onChange={(event) => setField("yandexSiteVerification", event.target.value)}
							placeholder="Yandex verification token"
							disabled={readOnly}
						/>
						<TextField
							label="Facebook / Meta domain verification"
							value={draft.facebookDomainVerification}
							onChange={(event) => setField("facebookDomainVerification", event.target.value)}
							placeholder="Meta domain verification token"
							disabled={readOnly}
						/>
					</div>
				</FormSection>

				{/* 4. Structured Data & Organization / Store Schema (Clean 2-Column Grids) */}
				<FormSection
					title="Organization & Local Store (Schema.org JSON-LD)"
					description="Structured data for Google Local pack and AI entity grounding. Leave blank to automatically inherit values from your Contact & Store settings."
				>
					<div className="space-y-4">
						<FormGrid>
							<TextField
								label="Legal business name"
								value={draft.organizationLegalName}
								onChange={(event) => setField("organizationLegalName", event.target.value)}
								placeholder="e.g. Ibrahim Mobile Store"
								disabled={readOnly}
							/>
							<TextField
								label="Country code"
								value={draft.organizationCountry}
								onChange={(event) => setField("organizationCountry", event.target.value)}
								placeholder="PK"
								hint="Two-letter ISO country code (e.g. PK)."
								autoComplete="country"
								disabled={readOnly}
							/>
						</FormGrid>

						<FormGrid>
							<TextField
								label="Customer service phone"
								value={draft.organizationPhone}
								onChange={(event) => setField("organizationPhone", event.target.value)}
								placeholder="+92 311 4512735"
								inputMode="tel"
								autoComplete="tel"
								disabled={readOnly}
							/>
							<TextField
								label="Support email"
								type="email"
								value={draft.organizationEmail}
								onChange={(event) => setField("organizationEmail", event.target.value)}
								placeholder="info@ibrahim-mobiles.com"
								inputMode="email"
								autoComplete="email"
								disabled={readOnly}
							/>
						</FormGrid>

						<FormGrid>
							<TextField
								label="Outlet street address"
								value={draft.organizationStreet}
								onChange={(event) => setField("organizationStreet", event.target.value)}
								placeholder="Shop no LG 42 Lower Ground, Hall Road"
								autoComplete="address-line1"
								disabled={readOnly}
							/>
							<TextField
								label="City"
								value={draft.organizationCity}
								onChange={(event) => setField("organizationCity", event.target.value)}
								placeholder="Lahore"
								autoComplete="address-level2"
								disabled={readOnly}
							/>
						</FormGrid>

						<FormGrid>
							<TextField
								label="Province / Region"
								value={draft.organizationRegion}
								onChange={(event) => setField("organizationRegion", event.target.value)}
								placeholder="Punjab"
								autoComplete="address-level1"
								disabled={readOnly}
							/>
							<TextField
								label="Postal code"
								value={draft.organizationPostalCode}
								onChange={(event) => setField("organizationPostalCode", event.target.value)}
								placeholder="54000"
								autoComplete="postal-code"
								disabled={readOnly}
							/>
						</FormGrid>

						<TextArea
							label="Social entity profiles (sameAs, one URL per line)"
							value={draft.organizationSameAs}
							onChange={(event) => setField("organizationSameAs", event.target.value)}
							rows={3}
							placeholder="https://facebook.com/ibrahimmobiles&#10;https://instagram.com/ibrahimmobiles&#10;https://tiktok.com/@ibrahimmobiles"
							hint="One URL per line. Injected into Google Organization schema for knowledge graph verification."
							disabled={readOnly}
						/>
					</div>
				</FormSection>

				{/* 5. Crawl Policy / Robots.txt Disallow Rules */}
				<FormSection
					title="Crawl Policy (robots.txt)"
					description="Paths to block from public search engine crawlers. Route handlers under /api/ are always blocked automatically."
				>
					<TextArea
						label="Disallow paths (one per line)"
						value={draft.robotsDisallow}
						onChange={(event) => setField("robotsDisallow", event.target.value)}
						rows={4}
						placeholder="/admin&#10;/account&#10;/checkout&#10;/cart"
						hint="Each line becomes a Disallow rule in robots.txt. All major AI search bots are permitted by default."
						disabled={readOnly}
					/>
				</FormSection>
			</div>
		</SettingsFormPanel>
	);
}
