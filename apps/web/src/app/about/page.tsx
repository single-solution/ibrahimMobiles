import type { Metadata } from "next";

import { breadcrumbNode, fitMetaDescription, siteSchemaIds, storeCountryName, webPageNode } from "@store/shared";

import AboutPageContent from "@/app/_components/about/AboutPageContent";
import { PageJsonLd } from "@/app/_components/seo/SiteJsonLd";
import { getStoreSettingsCached } from "@/lib/core/cached";
import { buildPageMetadata } from "@/lib/seo/pageMetadata";
import { getSeoSettings } from "@/lib/seo/seoSettings";
import { getSiteIdentity } from "@/lib/seo/siteIdentity";

export const revalidate = 3600;

async function aboutCopy() {
	const [store, seo] = await Promise.all([getStoreSettingsCached(), getSeoSettings()]);
	const storeName = seo.seoStoreName.trim() || store.siteName;
	const country = storeCountryName();
	const location = [store.storeAddressLine1, store.storeAddressLine2]
		.map((line) => line?.trim())
		.filter(Boolean)
		.join(", ");
	return {
		storeName,
		seo,
		title: `About Us — How We Inspect & Grade | ${storeName}`,
		headline: `About ${storeName}`,
		description: fitMetaDescription(`How ${storeName} inspects, grades and sells pre-owned and new phones and gadgets in ${country}.`, [
			"Warranty by grade and nationwide delivery.",
			location && location.length < 60 ? `Visit us at ${location}.` : "",
		]),
		tagline: store.siteTagline.trim(),
	};
}

export async function generateMetadata(): Promise<Metadata> {
	const copy = await aboutCopy();
	return buildPageMetadata({ title: copy.title, description: copy.description, canonical: `${copy.seo.siteUrl}/about`, robots: "index,follow", settings: copy.seo });
}

export default async function AboutPage() {
	const [copy, identity] = await Promise.all([aboutCopy(), getSiteIdentity().catch(() => null)]);
	const url = `${copy.seo.siteUrl}/about`;
	// AboutPage is about the physical store when an address is configured, else the organization.
	const aboutId = identity?.address?.street ? siteSchemaIds(copy.seo.siteUrl).localBusiness : siteSchemaIds(copy.seo.siteUrl).organization;
	return (
		<>
			<PageJsonLd
				nodes={[
					webPageNode({
						siteUrl: copy.seo.siteUrl,
						url,
						name: copy.headline,
						description: copy.description,
						type: ["AboutPage", "ContactPage"],
						hasBreadcrumb: true,
						aboutId,
						mainEntityId: aboutId,
					}),
					breadcrumbNode(url, [
						{ name: "Home", url: `${copy.seo.siteUrl}/` },
						{ name: copy.headline, url },
					]),
				]}
			/>
			<header className="app-page pt-8 text-center md:pt-12">
				<h1 className="font-headline text-page-title font-semibold text-[var(--color-ink-900)]">{copy.headline}</h1>
				{copy.tagline ? <p className="mx-auto mt-2 max-w-xl text-[15px] leading-relaxed text-[var(--color-ink-600)]">{copy.tagline}</p> : null}
			</header>
			<AboutPageContent />
		</>
	);
}
