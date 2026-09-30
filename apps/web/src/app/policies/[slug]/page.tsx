import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";

import { breadcrumbNode, fitMetaDescription, policyBySlug, policyPath, policyPlainText, POLICY_DOCUMENTS, webPageNode, type PolicySlug } from "@store/shared";

import { PageJsonLd } from "@/app/_components/seo/SiteJsonLd";
import { STOREFRONT_SHELL_CLASS } from "@/lib/layout/storefrontShell";
import { listPublishedPolicies, renderPolicy } from "@/lib/policies/policyContent";
import { buildPageMetadata } from "@/lib/seo/pageMetadata";
import { getSeoSettings } from "@/lib/seo/seoSettings";

/**
 * `/policies/{privacy|terms|returns|warranty|shipping}` — admin-authored
 * policy documents (Settings → Policies). Static + ISR: `settings` tag
 * busts on save, 1h safety net. An empty document 404s (and is left out of
 * the sitemap and footer) rather than serving a thin page.
 */
export const revalidate = 3600;
export const dynamicParams = false;

export function generateStaticParams() {
	return POLICY_DOCUMENTS.map((doc) => ({ slug: doc.slug }));
}

interface PolicyPageProps {
	params: Promise<{ slug: string }>;
}

const POLICY_PROSE_CLASS =
	"text-[14px] leading-relaxed text-[var(--color-ink-700)] md:text-[15px] [&_a]:text-[var(--color-accent-700)] [&_a]:underline [&_h2]:mb-2 [&_h2]:mt-7 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-[var(--color-ink-900)] first:[&_h2]:mt-0 [&_h3]:mb-1.5 [&_h3]:mt-5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-[var(--color-ink-900)] [&_li]:my-1 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2.5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--color-ink-200)] [&_blockquote]:pl-3";

async function loadPolicy(slug: string) {
	const doc = policyBySlug(slug);
	if (!doc) return null;
	const [rendered, seo] = await Promise.all([renderPolicy(doc.slug as PolicySlug), getSeoSettings()]);
	if (!rendered || !rendered.html) return null;
	const storeName = seo.seoStoreName.trim() || seo.siteName;
	const url = `${seo.siteUrl}${policyPath(doc.slug)}`;
	const description = fitMetaDescription(`${doc.title} for ${storeName}. ${doc.summary}`, [policyPlainText(rendered.html).slice(0, 200)]);
	return { doc, html: rendered.html, seo, storeName, url, description };
}

export async function generateMetadata({ params }: PolicyPageProps): Promise<Metadata> {
	const { slug } = await params;
	const policy = await loadPolicy(slug);
	if (!policy) {
		return { title: "Not found", robots: { index: false, follow: true } };
	}
	return buildPageMetadata({
		title: `${policy.doc.title} | ${policy.storeName}`,
		socialTitle: policy.doc.title,
		description: policy.description,
		canonical: policy.url,
		robots: "index,follow",
		settings: policy.seo,
	});
}

export default async function PolicyPage({ params }: PolicyPageProps) {
	const { slug } = await params;
	const policy = await loadPolicy(slug);
	if (!policy) {
		notFound();
	}
	const others = (await listPublishedPolicies()).filter((doc) => doc.slug !== policy.doc.slug);
	return (
		<>
			<PageJsonLd
				nodes={[
					webPageNode({ siteUrl: policy.seo.siteUrl, url: policy.url, name: policy.doc.title, description: policy.description, hasBreadcrumb: true }),
					breadcrumbNode(policy.url, [
						{ name: "Home", url: `${policy.seo.siteUrl}/` },
						{ name: policy.doc.title, url: policy.url },
					]),
				]}
			/>
			<div className={`${STOREFRONT_SHELL_CLASS} pb-24 pt-6 md:pb-16 md:pt-10`}>
				<nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-[var(--color-ink-500)] sm:gap-1.5 sm:text-sm">
					<Link href="/" className="hover:text-[var(--color-ink-800)]">
						Home
					</Link>
					<ChevronRight size={14} aria-hidden className="shrink-0" />
					<span className="text-[var(--color-ink-800)]">{policy.doc.title}</span>
				</nav>
				<div className="mt-4 grid gap-8 md:mt-6 md:grid-cols-[minmax(0,1fr)_240px]">
					<article className="min-w-0 rounded-[var(--radius-xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-sm)] md:p-8">
						<h1 className="font-headline text-page-title font-semibold text-[var(--color-ink-900)]">{policy.doc.title}</h1>
						<p className="mt-1 text-[13px] text-[var(--color-ink-500)]">{policy.doc.summary}</p>
						<div className={`mt-6 ${POLICY_PROSE_CLASS}`} dangerouslySetInnerHTML={{ __html: policy.html }} />
					</article>
					{others.length > 0 ? (
						<aside aria-label="Other policies" className="md:sticky md:top-[calc(var(--desktop-header-h)+24px)] md:self-start">
							<h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Help &amp; policies</h2>
							<ul className="mt-3 space-y-1.5">
								{others.map((doc) => (
									<li key={doc.slug}>
										<Link href={policyPath(doc.slug)} className="text-[14px] font-medium text-[var(--color-ink-800)] hover:text-[var(--color-accent-700)] hover:underline">
											{doc.title}
										</Link>
									</li>
								))}
							</ul>
						</aside>
					) : null}
				</div>
			</div>
		</>
	);
}
