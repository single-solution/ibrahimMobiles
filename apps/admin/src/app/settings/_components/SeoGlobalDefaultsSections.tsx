"use client";

import { formatPrice, formatStoreNumber } from "@store/shared";

import { FormSection } from "@/components/forms/FormSection";
import { SelectField } from "@/components/forms/SelectField";
import { TextField } from "@/components/forms/TextField";
import { TextArea } from "@/components/forms/TextArea";
import { ImageUpload } from "@/components/shared/uploads/ImageUpload";
import { FormGrid } from "@/app/settings/_components/settingsWorkspaceUi";
import { LOCAL_BUSINESS_TYPE_OPTIONS, type SeoGlobalDraft, type SetSeoField } from "./seoSettingsModel";

interface SeoGlobalSectionProps {
	seoDraft: SeoGlobalDraft;
	setSeoField: SetSeoField;
	canUpdate: boolean;
}

interface SeoMetadataDefaultsSectionProps extends SeoGlobalSectionProps {
	siteName: string;
	titlePreview: string;
}

export function SeoMetadataDefaultsSection({ seoDraft, setSeoField, canUpdate, siteName, titlePreview }: SeoMetadataDefaultsSectionProps) {
	return (
		<FormSection title="Metadata & Social Sharing Defaults" description="Default titles, descriptions, and share images used when a page has no custom override.">
			<div className="grid gap-6 lg:grid-cols-12">
				{/* Left column: Text fields (7 cols) */}
				<div className="space-y-4 lg:col-span-7">
					<FormGrid>
						<TextField
							label="SEO store name override"
							value={seoDraft.seoStoreName}
							onChange={(event) => setSeoField("seoStoreName", event.target.value)}
							placeholder={siteName}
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
						<span className="font-semibold text-[var(--color-ink-500)]">Title Preview:</span> <span className="font-medium text-[var(--color-ink-900)]">{titlePreview}</span>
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
	);
}

export function SeoVerificationsSection({ seoDraft, setSeoField, canUpdate }: SeoGlobalSectionProps) {
	return (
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
	);
}

export function SeoCrawlPolicySection({ seoDraft, setSeoField, canUpdate }: SeoGlobalSectionProps) {
	return (
		<FormSection title="Crawl Policy (robots.txt)" description="Paths to block from public search engine crawlers. Route handlers under /api/ are always blocked automatically.">
			<TextArea
				label="Disallow paths (one per line)"
				value={seoDraft.robotsDisallow}
				onChange={(event) => setSeoField("robotsDisallow", event.target.value)}
				rows={4}
				placeholder="/admin&#10;/account&#10;/checkout&#10;/cart"
				hint="Each line becomes a Disallow rule in robots.txt. Internal routes (/_listing/, /_search, /api/, /account, /cart, /checkout) are always blocked."
				disabled={!canUpdate}
			/>
			<SelectField
				className="mt-4"
				label="AI model-training crawlers"
				value={seoDraft.aiTrainingCrawlers}
				onChange={(event) => setSeoField("aiTrainingCrawlers", event.target.value === "block" ? "block" : "allow")}
				options={[
					{ value: "allow", label: "Allow (default)" },
					{ value: "block", label: "Block training-only bots" },
				]}
				hint="AI search and answer bots (OAI-SearchBot, ChatGPT-User, PerplexityBot, Claude-SearchBot, Bingbot, Googlebot) are always allowed so the store can be cited. Blocking only affects crawlers that collect training data (GPTBot, Google-Extended, CCBot, ClaudeBot, Applebot-Extended, Bytespider, Meta-ExternalAgent)."
				disabled={!canUpdate}
			/>
		</FormSection>
	);
}

/** Structured location data for Google's LocalBusiness rich results / Maps consistency. */
export function SeoLocalSeoSection({ seoDraft, setSeoField, canUpdate }: SeoGlobalSectionProps) {
	return (
		<FormSection
			title="Local SEO (structured address & map pin)"
			description="Used in LocalBusiness structured data with the store address above. Enter exactly what your Google Business Profile shows — name, address and phone must match everywhere. Leave blank rather than guess; blank fields are omitted."
		>
			<div className="space-y-4">
				<FormGrid>
					<TextField label="City" value={seoDraft.orgCity} onChange={(event) => setSeoField("orgCity", event.target.value)} placeholder="Lahore" disabled={!canUpdate} />
					<TextField
						label="Province / region"
						value={seoDraft.orgRegion}
						onChange={(event) => setSeoField("orgRegion", event.target.value)}
						placeholder="Punjab"
						disabled={!canUpdate}
					/>
				</FormGrid>
				<FormGrid>
					<TextField
						label="Postal code"
						value={seoDraft.orgPostalCode}
						onChange={(event) => setSeoField("orgPostalCode", event.target.value)}
						placeholder="54000"
						disabled={!canUpdate}
					/>
					<SelectField
						label="Business type"
						value={seoDraft.businessType}
						onChange={(event) => setSeoField("businessType", event.target.value)}
						options={LOCAL_BUSINESS_TYPE_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
						disabled={!canUpdate}
					/>
				</FormGrid>
				<FormGrid>
					<TextField
						label="Latitude"
						value={seoDraft.orgLatitude}
						onChange={(event) => setSeoField("orgLatitude", event.target.value)}
						placeholder="31.5731"
						inputMode="decimal"
						hint="From Google Maps: right-click your shop pin → copy the coordinates."
						disabled={!canUpdate}
					/>
					<TextField
						label="Longitude"
						value={seoDraft.orgLongitude}
						onChange={(event) => setSeoField("orgLongitude", event.target.value)}
						placeholder="74.3106"
						inputMode="decimal"
						disabled={!canUpdate}
					/>
				</FormGrid>
				<TextField
					label="Price range (optional)"
					value={seoDraft.priceRange}
					onChange={(event) => setSeoField("priceRange", event.target.value)}
					placeholder={`$$ or ${formatPrice(5_000)} – ${formatStoreNumber(500_000)}`}
					hint="Shown as priceRange in LocalBusiness markup. Keep under 100 characters."
					disabled={!canUpdate}
				/>
			</div>
		</FormSection>
	);
}
