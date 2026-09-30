"use client";

import type { StoreSettings } from "@store/shared";

import { FormSection } from "@/components/forms/FormSection";
import { TextField } from "@/components/forms/TextField";
import { TextArea } from "@/components/forms/TextArea";
import { BrandImageUpload } from "@/components/shared/uploads/BrandImageUpload";
import { FormGrid } from "@/app/settings/_components/settingsWorkspaceUi";
import type { SetStoreField } from "./seoSettingsModel";
import { STORE_PHONE_EXAMPLE } from "@store/shared";

interface SeoStoreProfileSectionsProps {
	storeDraft: StoreSettings;
	setStoreField: SetStoreField;
	canUpdate: boolean;
	envFallbackStorefrontUrl: string;
}

export function SeoStorefrontIdentitySection({ storeDraft, setStoreField, canUpdate, envFallbackStorefrontUrl }: SeoStoreProfileSectionsProps) {
	return (
		<FormSection title="Storefront Identity & Brand" description="Site name, tagline, public domain URL, and brand logos used across the storefront, schema, and page headers.">
			<FormGrid>
				<TextField
					label="Site name"
					value={storeDraft.siteName}
					onChange={(event) => setStoreField("siteName", event.target.value)}
					placeholder="e.g. Your Store Name"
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
				placeholder="One-liner explaining what your store sells (e.g. Pre-owned phones & gadgets with warranty)."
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
	);
}

export function SeoLocalBusinessSection({ storeDraft, setStoreField, canUpdate }: Omit<SeoStoreProfileSectionsProps, "envFallbackStorefrontUrl">) {
	return (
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
						placeholder={STORE_PHONE_EXAMPLE}
						inputMode="tel"
						autoComplete="tel"
						disabled={!canUpdate}
					/>
					<TextField
						label="Customer WhatsApp"
						value={storeDraft.whatsappNumber}
						onChange={(event) => setStoreField("whatsappNumber", event.target.value)}
						placeholder={STORE_PHONE_EXAMPLE}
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
						placeholder="support@yourstore.com"
						inputMode="email"
						autoComplete="email"
						disabled={!canUpdate}
					/>
					<TextField
						label="Landline phone (Optional)"
						value={storeDraft.supportLandline}
						onChange={(event) => setStoreField("supportLandline", event.target.value)}
						placeholder={STORE_PHONE_EXAMPLE}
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
						placeholder="Street, area, city, postcode, country"
						autoComplete="address-line2"
						disabled={!canUpdate}
					/>
				</FormGrid>

				<TextField
					label="Store opening hours"
					value={storeDraft.storeHours}
					onChange={(event) => setStoreField("storeHours", event.target.value)}
					placeholder="Mon–Sat · 11:00 AM – 10:00 PM"
					hint="Shown in the footer, contact section, and parsed for Schema openingHours."
					disabled={!canUpdate}
				/>
			</div>
		</FormSection>
	);
}

export function SeoSocialPixelsSection({ storeDraft, setStoreField, canUpdate }: Omit<SeoStoreProfileSectionsProps, "envFallbackStorefrontUrl">) {
	return (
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
						placeholder="https://facebook.com/yourstore"
						disabled={!canUpdate}
					/>
					<TextField
						label="Instagram profile URL"
						value={storeDraft.socialInstagram}
						onChange={(event) => setStoreField("socialInstagram", event.target.value)}
						placeholder="https://instagram.com/yourstore"
						disabled={!canUpdate}
					/>
				</FormGrid>

				<FormGrid>
					<TextField
						label="TikTok profile URL"
						value={storeDraft.socialTiktok}
						onChange={(event) => setStoreField("socialTiktok", event.target.value)}
						placeholder="https://tiktok.com/@yourstore"
						disabled={!canUpdate}
					/>
					<TextField
						label="YouTube channel URL"
						value={storeDraft.socialYoutube}
						onChange={(event) => setStoreField("socialYoutube", event.target.value)}
						placeholder="https://youtube.com/@yourstore"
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

				<TextField
					label="Google Business Profile URL"
					value={storeDraft.googleBusinessProfileUrl}
					onChange={(event) => setStoreField("googleBusinessProfileUrl", event.target.value)}
					placeholder="https://g.page/r/…"
					hint="In Google Business Profile click Share and paste the link (https://). Added to the Organization sameAs so Google ties the profile to this site — keep name, address and phone identical on both."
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
	);
}
