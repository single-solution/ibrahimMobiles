import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Bricolage_Grotesque, Oswald } from "next/font/google";
import { Footer } from "@/components/layout/Footer";
import { AppShell } from "@/components/layout/AppShell";
import { MarketingPixels, MarketingPixelsNoScript } from "@/app/_components/marketing/MarketingPixels";
import { MarketingTagLoader } from "@/app/_components/marketing/MarketingTagLoader";
import { ConsentBanner } from "@/components/consent/ConsentBanner";
import { ConversionTracking } from "@/components/telemetry/ConversionTracking";
import { StorefrontTelemetry } from "@/components/telemetry/StorefrontTelemetry";
import { ClientErrorReporter } from "@/components/telemetry/ClientErrorReporter";
import { getStorefrontBaseUrl } from "@/lib/core/baseUrl";
import { getAttributesCached, getCategoriesCached, getGradesCached, getIntegrationSettingsCached, getStoreSettingsCached } from "@/lib/core/cached";
import { getChatSettings } from "@/lib/chat/chatSettings";
import { ChatSettingsProvider } from "@/lib/chat/chatSettingsContext";
import {
	applyTitleTemplate,
	hasAnyMarketingTag,
	isConsentRequired,
	isGa4ManagedByGtm,
	openGraphLocale,
	resolveMarketingTagIds,
	seoLanguageTag,
	toClientChatSettings,
	toClientStoreSettings,
} from "@store/shared";
import { getSeoSettings } from "@/lib/seo/seoSettings";
import { firstCategoryHref } from "@/lib/catalog/productPaths";
import { getAllEngineVerifications } from "@/lib/seo/googleVerification";
import { ReferenceProvider, type CategoryReference, type ReferenceData } from "@/lib/core/storefrontReferenceContext";
import "./globals.css";
import { StoreSettingsProvider } from "@store/ui";

/* Body face. Variable `wght` only — the `opsz` axis roughly doubled the
   woff2 for no visible gain at storefront sizes. Weights in use: 400–800. */
const bricolageGrotesque = Bricolage_Grotesque({
	subsets: ["latin"],
	variable: "--font-bricolage",
	display: "swap",
});

/* Headline face — every `font-headline` use is `font-semibold`, so ship the
   single static 600 cut and don't preload it (it would compete with the
   LCP image on slow 4G; `swap` paints the fallback meanwhile). */
const oswald = Oswald({
	subsets: ["latin"],
	variable: "--font-oswald",
	display: "swap",
	weight: "600",
	preload: false,
});

/** Origin product images are served from (R2/S3 public base, unoptimized
 *  `next/image`), for the `<link rel="preconnect">` in <head>. */
function resolveImageOrigin(publicUrlBase: string | undefined): string | null {
	const raw = publicUrlBase?.trim() || process.env.AWS_S3_PUBLIC_URL_BASE?.trim();
	if (!raw) {
		return null;
	}
	try {
		return new URL(raw).origin;
	} catch {
		return null;
	}
}

export async function generateMetadata(): Promise<Metadata> {
	const [{ siteName, siteTagline, brandFaviconLight, brandFaviconDark }, seoSettings, engineVerifications, storefrontBaseUrl] = await Promise.all([
		getStoreSettingsCached(),
		getSeoSettings(),
		getAllEngineVerifications(),
		getStorefrontBaseUrl(),
	]);
	const defaultOg = seoSettings.defaultOgImageUrl || undefined;
	const storeName = seoSettings.seoStoreName.trim() || siteName;
	const defaultTitle = siteTagline.trim() ? `${storeName} — ${siteTagline.trim()}` : storeName;
	const defaultDescription = seoSettings.defaultDescription.trim() || siteTagline;
	// Admin title template (`{title} | {storeName}`) drives every simple page
	// title. Pages whose composed SEO title already carries the store name
	// pass `title: { absolute }` so the brand is never appended twice.
	const titleTemplate = applyTitleTemplate(seoSettings.titleTemplate || "{title} | {storeName}", { title: "%s", storeName });

	/* Build the favicon descriptor list dynamically so the browser
     gets the admin-uploaded mark when present. When neither variant is
     set we publish nothing here and Next's file-based `app/icon.svg` /
     `app/apple-icon.svg` metadata takes over. When both
     variants exist, the `media` queries let the browser pick the
     right one for the user's system theme; if only one is set we
     publish it without a media query so it applies everywhere. */
	const faviconLight = brandFaviconLight.trim();
	const faviconDark = brandFaviconDark.trim();
	const iconDescriptors: Array<{ url: string; media?: string }> = [];
	if (faviconLight && faviconDark) {
		iconDescriptors.push({ url: faviconLight, media: "(prefers-color-scheme: light)" });
		iconDescriptors.push({ url: faviconDark, media: "(prefers-color-scheme: dark)" });
	} else if (faviconLight) {
		iconDescriptors.push({ url: faviconLight });
	} else if (faviconDark) {
		iconDescriptors.push({ url: faviconDark });
	}

	const otherVerification: Record<string, string> = {};
	if (engineVerifications.bing) {
		otherVerification["msvalidate.01"] = engineVerifications.bing;
	}
	if (engineVerifications.facebook) {
		otherVerification["facebook-domain-verification"] = engineVerifications.facebook;
	}

	return {
		metadataBase: new URL(storefrontBaseUrl),
		title: {
			default: defaultTitle,
			template: titleTemplate.includes("%s") ? titleTemplate : `%s | ${storeName}`,
		},
		description: defaultDescription,
		applicationName: storeName,
		// No root `alternates.canonical`: it is inherited by every route that
		// doesn't set its own, which pointed about/cart/account at `/`.
		// Indexable pages set their own canonical.
		openGraph: {
			type: "website",
			siteName: storeName,
			title: defaultTitle,
			description: defaultDescription,
			url: storefrontBaseUrl,
			locale: openGraphLocale(),
			images: defaultOg ? [defaultOg] : undefined,
		},
		twitter: {
			card: defaultOg ? "summary_large_image" : "summary",
			title: defaultTitle,
			description: defaultDescription,
			images: defaultOg ? [defaultOg] : undefined,
		},
		robots: {
			index: true,
			follow: true,
			googleBot: {
				index: true,
				follow: true,
				"max-video-preview": -1,
				"max-image-preview": "large",
				"max-snippet": -1,
			},
		},
		// Only override when an admin-uploaded favicon exists; otherwise the
		// file-based `app/icon.svg` / `app/apple-icon.svg` are emitted.
		icons: iconDescriptors.length > 0 ? { icon: iconDescriptors } : undefined,
		formatDetection: {
			telephone: false,
		},
		verification: {
			google: engineVerifications.google || undefined,
			yandex: engineVerifications.yandex || undefined,
			other: Object.keys(otherVerification).length > 0 ? otherVerification : undefined,
		},
	};
}

export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	viewportFit: "cover",
	/* Mirrors `--color-canvas` — the browser chrome tints to match the
     storefront's light surface. */
	themeColor: "#f8fbf8",
};

interface RootLayoutProps {
	children: React.ReactNode;
}

async function loadStorefrontReference(): Promise<ReferenceData> {
	// Both reads are short, fully cached, and tag-revalidated by admin
	// mutations. Fetch in parallel — they're independent.
	try {
		const [grades, attributes, rawCategories] = await Promise.all([getGradesCached(), getAttributesCached(), getCategoriesCached()]);
		const categories: CategoryReference[] = rawCategories.map((category) => ({
			slug: category.slug,
			label: category.label,
			description: category.description,
			icon: category.icon,
			iconNode: category.iconNode,
			isActive: category.isActive,
			sortOrder: category.sortOrder,
		}));
		return { grades, attributes, categories };
	} catch {
		// Atlas hiccup at boot must not crash the root layout — the page can
		// still render with empty grades/categories and a skeleton UI.
		return { grades: [], attributes: [], categories: [] };
	}
}

export default async function RootLayout({ children }: RootLayoutProps) {
	const [settings, reference, chatSettings, integration] = await Promise.all([
		getStoreSettingsCached(),
		loadStorefrontReference(),
		getChatSettings(),
		getIntegrationSettingsCached(),
	]);
	// Policy documents are only rendered server-side (`/policies/*`) — keep
	// their long HTML out of the client settings payload on every page.
	// Explicit allowlist — templates, policy HTML, COD thresholds and tag config stay on the server.
	const storefrontSettings = toClientStoreSettings(settings);
	const tagIds = resolveMarketingTagIds(settings);
	const consentRequired = isConsentRequired({ bannerEnabled: settings.consentBannerEnabled, hasTags: hasAnyMarketingTag(tagIds) });
	const catalogHomeHref = firstCategoryHref(reference.categories) ?? "/";
	const imageOrigin = resolveImageOrigin(integration.awsS3PublicUrlBase);
	return (
		<html
			lang={seoLanguageTag()}
			className={`${bricolageGrotesque.variable} ${oswald.variable}`}
			// Tells Next.js the smooth scroll on <html> is intentional and that
			// it should *disable* it temporarily during route transitions
			// (otherwise jumping to a new page does a multi-second scroll
			// animation back to the top). Required by Next 16+ to silence the
			// "missing-data-scroll-behavior" warning.
			data-scroll-behavior="smooth"
			// `RevealRoot` adds `js-reveal` after mount (arms the below-the-fold
			// entrance), so the client className intentionally diverges.
			suppressHydrationWarning
		>
			<head>
				{/* Preconnect to the origin product images are served from
				    (unoptimized `next/image` → R2/S3 public base). Saves
				    ~100–250 ms of DNS/TLS on the LCP image on a cold visit.
				    No `crossOrigin`: <img> requests are credential-less
				    no-cors, which uses the non-CORS connection pool. */}
				{imageOrigin ? <link rel="preconnect" href={imageOrigin} /> : null}
				<MarketingPixels ids={tagIds} consentRequired={consentRequired} ga4ViaGtm={isGa4ManagedByGtm(tagIds, settings)} />
			</head>
			<body
				// Browser extensions (Grammarly, ColorZilla, password managers,
				// etc.) inject `data-*` attributes onto <body> before React
				// hydrates. Those attributes are out of our control and React
				// can't safely diff them, so we suppress the warning here. This
				// does NOT suppress mismatches in our own components.
				suppressHydrationWarning
			>
				<ClientErrorReporter />
				<Suspense fallback={null}>
					<StorefrontTelemetry />
				</Suspense>
				<MarketingPixelsNoScript googleTagManagerId={tagIds.gtm} consentRequired={consentRequired} />
				<MarketingTagLoader metaPixelId={tagIds.meta} tiktokPixelId={tagIds.tiktok} />
				<ConversionTracking />
				<StoreSettingsProvider value={storefrontSettings}>
					<ChatSettingsProvider value={toClientChatSettings(chatSettings)}>
						<ReferenceProvider value={reference}>
							<AppShell footer={<Footer settings={settings} catalogHomeHref={catalogHomeHref} showCookieSettings={consentRequired} />}>{children}</AppShell>
							{consentRequired ? <ConsentBanner /> : null}
						</ReferenceProvider>
					</ChatSettingsProvider>
				</StoreSettingsProvider>
			</body>
		</html>
	);
}
