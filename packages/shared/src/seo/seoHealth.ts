/**
 * SEO health — a pure, data-in / report-out evaluator behind the admin
 * "SEO health" dashboard card and the `/settings/seo-health` checklist.
 *
 * The admin server loader (`apps/admin/src/lib/server/seoHealth.ts`) builds
 * a {@link SeoHealthInput} snapshot from Mongo, env and best-effort HTTP
 * probes of the storefront; everything here is deterministic so every status
 * branch is unit-tested. No DB, network or env access in this module.
 *
 * Each check tells the owner what we found (with counts), why it matters and
 * the numbered steps to fix it, following the "SEO operations checklist" in
 * `docs/seo-automation-plan.md`, with deep links into the admin and the
 * external consoles (Search Console, Bing Webmaster, Merchant Center,
 * Google Business Profile).
 */

import { INDEXNOW_KEY_PATH } from "./indexNow";
import type { StoreSettings } from "../storeSettings";

export type SeoHealthStatus = "ok" | "warning" | "error";

export type SeoHealthGroup = "setup" | "crawling" | "local" | "content" | "feeds" | "operations";

export const SEO_HEALTH_GROUPS: ReadonlyArray<{ id: SeoHealthGroup; label: string; description: string }> = [
	{ id: "setup", label: "Setup & verification", description: "Canonical address and search-engine ownership." },
	{ id: "crawling", label: "Crawling & indexing", description: "Can search engines and AI assistants reach and index the shop?" },
	{ id: "local", label: "Local business", description: "Name, address, phone and profiles for Maps and the local pack." },
	{ id: "content", label: "Content quality", description: "Copy, photos and metadata that decide how pages rank and look in results." },
	{ id: "feeds", label: "Feeds & integrations", description: "Shopping feeds for Google Merchant Center, Meta and TikTok." },
	{ id: "operations", label: "Operations", description: "Background jobs and cache refresh that keep search data current." },
];

export interface SeoHealthLink {
	label: string;
	href: string;
	/** Opens outside the admin (external console / storefront URL). */
	external?: boolean;
}

export interface SeoHealthSampleItem {
	label: string;
	href: string;
}

export interface SeoHealthCheck {
	id: string;
	group: SeoHealthGroup;
	title: string;
	status: SeoHealthStatus;
	/** What we found, with counts. */
	summary: string;
	/** 1–2 sentences. */
	whyItMatters: string;
	/** Numbered fix instructions (rendered as an ordered list). */
	steps: string[];
	links: SeoHealthLink[];
	count?: number;
	sampleItems?: SeoHealthSampleItem[];
	/** Can't be verified automatically from the admin — the owner confirms it by hand. */
	manual?: boolean;
}

export interface SeoHealthSummary {
	ok: number;
	warning: number;
	error: number;
	total: number;
	/** `ok` when every check passes. */
	worstStatus: SeoHealthStatus;
	/** 0–100: ok = 1, warning = 0.5, error = 0, averaged. */
	score: number;
}

export interface SeoHealthReport {
	checkedAt: string;
	siteUrl: string;
	checks: SeoHealthCheck[];
	summary: SeoHealthSummary;
}

/** Result of one best-effort HTTP probe of the storefront. */
export interface SeoHealthProbe {
	/** HTTP status, or null when the request failed (DNS, TLS, timeout). */
	status: number | null;
	error?: string;
	/** (Truncated) response body where a check needs it — robots.txt, key file. */
	body?: string;
	/** Merchant feed: number of `<item>` elements. */
	itemCount?: number;
}

export type SeoHealthPolicySlug = "privacy" | "returns" | "shipping" | "terms";

export interface SeoHealthProbes {
	/** Set when probes were not run at all (e.g. no usable storefront URL). */
	skippedReason?: string;
	robots?: SeoHealthProbe;
	sitemap?: SeoHealthProbe;
	llms?: SeoHealthProbe;
	indexNowKey?: SeoHealthProbe;
	merchantFeed?: SeoHealthProbe;
	policyPages?: Partial<Record<SeoHealthPolicySlug, SeoHealthProbe>>;
}

export interface SeoHealthImageInfo {
	url?: string;
	width?: number;
	height?: number;
}

export interface SeoHealthCategoryRow {
	id: string;
	slug: string;
	label: string;
	/** Structured-content summary (the intro under the H1). */
	summary?: string;
	bulletCount: number;
	faqCount: number;
	seoTitle?: string;
	seoDescription?: string;
}

/** One active, non-archived product. */
export interface SeoHealthProductRow {
	id: string;
	name: string;
	brandName?: string;
	slug: string;
	categorySlug: string;
	seoTitle?: string;
	seoDescription?: string;
	noindex?: boolean;
	canonicalUrl?: string;
	/** Stored alt of every gallery image, in order (length = image count). */
	imageAlts: string[];
	/** Source dimensions of `images[0]` when known. */
	hero?: { width?: number; height?: number };
}

export interface SeoHealthIntentSurfaceStats {
	total: number;
	indexable: number;
	/** A few surfaces below the threshold. */
	samples: Array<{ categorySlug: string; brandSlug: string; gradeSlug: string; productCount: number; inStockVariantCount: number }>;
	/** ISO — most recent `lastStockCheckAt`. */
	lastCheckedAt?: string | null;
	minInStockVariants: number;
	minProducts: number;
}

export interface SeoHealthCronHeartbeat {
	job: string;
	lastRunAt: string | null;
	ok: boolean;
}

export type SeoHealthStoreFields = Pick<
	StoreSettings,
	| "siteName"
	| "supportPhone"
	| "whatsappNumber"
	| "storeAddressLine1"
	| "storeAddressLine2"
	| "storeHours"
	| "brandLogoLight"
	| "brandLogoDark"
	| "socialFacebook"
	| "socialInstagram"
	| "socialTiktok"
	| "socialYoutube"
	| "socialGoogleMaps"
	| "googleBusinessProfileUrl"
>;

export interface SeoHealthInput {
	checkedAt: string;
	/** Resolved canonical storefront origin (no trailing slash). */
	siteUrl: string;
	siteUrlSource: "settings" | "env" | "fallback";
	store: SeoHealthStoreFields;
	/** Whether each policy document has visible content (absent key = unknown). */
	policies: Partial<Record<SeoHealthPolicySlug, boolean>>;
	seo: {
		googleSiteVerification: string;
		bingSiteVerification: string;
		/** Admin `seo.robotsDisallow` (null = never saved → storefront default). */
		robotsDisallow: string[] | null;
		titleTemplate: string;
		defaultDescription: string;
		ogImageDefault: SeoHealthImageInfo | null;
		city: string;
		region: string;
		postalCode: string;
		geo: { latitude: number; longitude: number } | null;
		businessType: string;
	};
	env: {
		/** Valid `INDEXNOW_KEY` on the admin, or null. */
		indexNowKey: string | null;
		/** Set but not 8–128 chars of `[A-Za-z0-9-]`. */
		indexNowKeyInvalid?: boolean;
		merchantFeedTokenSet: boolean;
		revalidateSecretSet: boolean;
		/** Admin-side view only — the storefront env is not visible here. */
		cronSecretSet: boolean;
	};
	probes: SeoHealthProbes;
	/** Active categories; null when loading failed. */
	categories: SeoHealthCategoryRow[] | null;
	/** Active, non-archived products; null when loading failed. */
	products: SeoHealthProductRow[] | null;
	intentSurfaces: SeoHealthIntentSurfaceStats | null;
	/** Scheduler heartbeats when a model records them; null = not tracked. */
	cronHeartbeats: SeoHealthCronHeartbeat[] | null;
}

// ─── Thresholds ───────────────────────────────────────────────────────────

export const SEO_HEALTH_THRESHOLDS = {
	/** Open Graph / social card recommended minimum. */
	ogMinWidth: 1200,
	ogMinHeight: 630,
	/** Google product image guidance: 800 px+ on the short side reads sharp and zoomable. */
	productHeroMinSide: 800,
	/** Brand + name shorter than this is too thin to rank on. */
	productTitleMinLength: 15,
	/** Samples listed per check. */
	sampleLimit: 5,
	/** Cron heartbeat older than this is stale. */
	cronStaleHours: 36,
} as const;

// ─── External consoles & admin deep links ─────────────────────────────────

export const SEO_HEALTH_EXTERNAL = {
	searchConsole: "https://search.google.com/search-console",
	bingWebmaster: "https://www.bing.com/webmasters",
	merchantCenter: "https://merchants.google.com",
	businessProfile: "https://business.google.com",
	richResultsTest: "https://search.google.com/test/rich-results",
	indexNow: "https://www.indexnow.org",
} as const;

const ADMIN = {
	seo: "/settings?tab=seo",
	policies: "/settings?tab=policies",
	categories: "/categories",
	products: "/products",
	productsWithoutPhotos: "/products?photos=without",
	health: "/settings/seo-health",
} as const;

export function seoHealthProductHref(id: string, panel: "details" | "seo" = "details"): string {
	return `/products?product=${encodeURIComponent(id)}&panel=${panel}`;
}

export function seoHealthCategoryHref(row: Pick<SeoHealthCategoryRow, "id" | "slug">): string {
	return `/categories?category=${encodeURIComponent(row.slug)}&drawer=category&item=${encodeURIComponent(row.id)}`;
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function plural(count: number, singular: string, pluralForm?: string): string {
	return `${count} ${count === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

function filled(value: string | null | undefined): boolean {
	return typeof value === "string" && value.trim().length > 0;
}

function isHttpUrl(value: string | null | undefined): boolean {
	return typeof value === "string" && /^https?:\/\/\S+$/i.test(value.trim());
}

function probeOk(probe: SeoHealthProbe | undefined): boolean {
	return !!probe && probe.status !== null && probe.status >= 200 && probe.status < 300;
}

function describeProbe(probe: SeoHealthProbe | undefined): string {
	if (!probe) return "not checked";
	if (probe.status === null) return probe.error ? `unreachable (${probe.error})` : "unreachable";
	return `HTTP ${probe.status}`;
}

function siteLink(siteUrl: string, path: string, label: string): SeoHealthLink {
	return { label, href: `${siteUrl}${path}`, external: true };
}

function normaliseText(value: string): string {
	return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Stored alt that says nothing: empty or a camera / upload filename. */
export function isWeakImageAlt(alt: string | null | undefined): boolean {
	const value = (alt ?? "").trim();
	if (!value) return true;
	return /\.(jpe?g|png|webp|gif|heic|avif)$/i.test(value) || /^(img|dsc|pxl|image|photo|screenshot)[\s_-]?\d/i.test(value);
}

/**
 * True when robots.txt has a `User-agent: *` group with `Disallow: /` —
 * the "staging" rule that removes the whole site from search.
 */
export function robotsBlocksEverything(body: string): boolean {
	let agents: string[] = [];
	let inRules = false;
	let starGroup = false;
	for (const rawLine of body.split(/\r?\n/)) {
		const line = rawLine.replace(/#.*$/, "").trim();
		if (!line) continue;
		const colon = line.indexOf(":");
		if (colon < 0) continue;
		const field = line.slice(0, colon).trim().toLowerCase();
		const value = line.slice(colon + 1).trim();
		if (field === "user-agent") {
			if (inRules) {
				agents = [];
				inRules = false;
			}
			agents.push(value.toLowerCase());
			starGroup = agents.includes("*");
			continue;
		}
		if (field === "allow" || field === "disallow") {
			inRules = true;
			if (starGroup && field === "disallow" && value === "/") return true;
		}
	}
	return false;
}

function samplesOf<T>(rows: readonly T[], toSample: (row: T) => SeoHealthSampleItem): SeoHealthSampleItem[] {
	return rows.slice(0, SEO_HEALTH_THRESHOLDS.sampleLimit).map(toSample);
}

function productLabel(row: SeoHealthProductRow): string {
	const brand = (row.brandName ?? "").trim();
	const name = row.name.trim();
	if (!brand || name.toLowerCase().startsWith(brand.toLowerCase())) return name;
	return `${brand} ${name}`;
}

function productSample(panel: "details" | "seo") {
	return (row: SeoHealthProductRow): SeoHealthSampleItem => ({ label: productLabel(row), href: seoHealthProductHref(row.id, panel) });
}

function categorySample(row: SeoHealthCategoryRow): SeoHealthSampleItem {
	return { label: row.label, href: seoHealthCategoryHref(row) };
}

function unavailable(id: string, group: SeoHealthGroup, title: string, what: string, links: SeoHealthLink[]): SeoHealthCheck {
	return {
		id,
		group,
		title,
		status: "warning",
		summary: `Couldn't load ${what} for this check.`,
		whyItMatters: "The check couldn't run, so a problem here would go unnoticed.",
		steps: ["Reload this page in a minute.", "If it keeps failing, check the admin server logs for database errors."],
		links,
	};
}

// ─── Setup & verification ─────────────────────────────────────────────────

function checkSiteUrl(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "site-url",
		group: "setup",
		title: "Canonical storefront URL",
		whyItMatters: "Every canonical tag, sitemap entry, feed link and structured-data ID is built from this address — a wrong one tells Google to index a different site.",
		steps: [
			"Open Admin → Settings → Store Identity & SEO and set “Public storefront URL” to the exact production origin, e.g. https://www.example.com.",
			"Set STOREFRONT_BASE_URL to the same value on both the storefront and admin deployments, then redeploy.",
			"Open the storefront once on the other host (without www, or http://) and confirm it redirects to this address.",
		],
		links: [{ label: "Site URL settings", href: ADMIN.seo }],
	};
	let parsed: URL | null = null;
	try {
		parsed = new URL(input.siteUrl);
	} catch {
		parsed = null;
	}
	if (!parsed || input.siteUrlSource === "fallback") {
		return { ...base, status: "error", summary: "No storefront URL is configured — the admin falls back to a local development address." };
	}
	const host = parsed.hostname.toLowerCase();
	if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost") || host.endsWith(".test")) {
		return { ...base, status: "error", summary: `The storefront URL is ${input.siteUrl}, a local address search engines can't reach.` };
	}
	if (parsed.protocol !== "https:") {
		return { ...base, status: "error", summary: `The storefront URL ${input.siteUrl} is not HTTPS. Google prefers HTTPS pages and browsers flag HTTP shops as “Not secure”.` };
	}
	if (parsed.pathname !== "/" && parsed.pathname !== "") {
		return { ...base, status: "warning", summary: `The storefront URL ${input.siteUrl} includes a path — it should be the bare origin.` };
	}
	const source = input.siteUrlSource === "settings" ? "admin settings" : "the STOREFRONT_BASE_URL environment variable";
	return { ...base, status: "ok", summary: `Canonical URL is ${parsed.origin} (from ${source}).` };
}

function checkSearchConsole(input: SeoHealthInput): SeoHealthCheck {
	const has = filled(input.seo.googleSiteVerification);
	return {
		id: "search-console",
		group: "setup",
		title: "Google Search Console verification",
		status: has ? "ok" : "warning",
		summary: has
			? "A Google verification token is saved and added to every page's <head>."
			: "No Google verification token is saved. If you verified with a DNS record instead, you can ignore this.",
		whyItMatters: "Search Console is the only place Google tells you which pages are indexed, which are excluded and why, and whether product rich results are valid.",
		steps: [
			"Open Google Search Console and add a property for your storefront (a Domain property via DNS TXT, or a URL-prefix property).",
			'For URL-prefix: choose “HTML tag”, copy only the content="…" token and paste it in Admin → Settings → Store Identity & SEO → Verifications, then Save.',
			"Press Verify in Search Console.",
			`Submit ${input.siteUrl}/sitemap.xml under Sitemaps.`,
			"Monthly: review Pages (indexing), Merchant listings, Product snippets and Breadcrumbs.",
		],
		links: [
			{ label: "Verifications", href: ADMIN.seo },
			{ label: "Google Search Console", href: SEO_HEALTH_EXTERNAL.searchConsole, external: true },
		],
	};
}

function checkBing(input: SeoHealthInput): SeoHealthCheck {
	const has = filled(input.seo.bingSiteVerification);
	return {
		id: "bing-webmaster",
		group: "setup",
		title: "Bing Webmaster Tools verification",
		status: has ? "ok" : "warning",
		summary: has ? "A Bing (msvalidate.01) token is saved." : "No Bing verification token is saved. If you imported the site from Search Console, you can ignore this.",
		whyItMatters: "Bing's index also powers ChatGPT search and Copilot answers, so a verified site and submitted sitemap help the shop get cited by AI assistants.",
		steps: [
			"Open Bing Webmaster Tools and add your site — “Import from Google Search Console” is the fastest route.",
			"Or choose the meta-tag method, copy the msvalidate.01 content token and paste it in Admin → Settings → Store Identity & SEO → Verifications, then Save and verify.",
			`Submit ${input.siteUrl}/sitemap.xml under Sitemaps.`,
		],
		links: [
			{ label: "Verifications", href: ADMIN.seo },
			{ label: "Bing Webmaster Tools", href: SEO_HEALTH_EXTERNAL.bingWebmaster, external: true },
		],
	};
}

// ─── Crawling & indexing ──────────────────────────────────────────────────

function probeSkippedCheck(base: Omit<SeoHealthCheck, "status" | "summary">, input: SeoHealthInput, what: string): SeoHealthCheck {
	return {
		...base,
		status: "warning",
		summary: `${what} could not be checked${input.probes.skippedReason ? `: ${input.probes.skippedReason}` : "."}`,
		steps: ["Set the canonical storefront URL first (see “Canonical storefront URL”).", "Press “Re-check now” on this page.", ...base.steps],
	};
}

function checkStorefrontReachable(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "storefront-reachable",
		group: "crawling",
		title: "robots.txt and sitemap are reachable",
		whyItMatters: "Crawlers read robots.txt and the sitemap before anything else; if either fails they slow down or stop discovering new products.",
		steps: [
			`Open ${input.siteUrl}/robots.txt and ${input.siteUrl}/sitemap.xml in a browser — both should load without an error.`,
			"If they fail, check that the storefront deployment is running and that its domain and STOREFRONT_BASE_URL match the URL above.",
			"After fixing, re-submit the sitemap in Search Console and Bing Webmaster Tools.",
		],
		links: [
			siteLink(input.siteUrl, "/robots.txt", "Open robots.txt"),
			siteLink(input.siteUrl, "/sitemap.xml", "Open sitemap.xml"),
			{ label: "Search Console", href: SEO_HEALTH_EXTERNAL.searchConsole, external: true },
		],
	};
	const { robots, sitemap } = input.probes;
	if (!robots && !sitemap) return probeSkippedCheck(base, input, "The storefront");
	const robotsOk = probeOk(robots);
	const sitemapOk = probeOk(sitemap);
	const sitemapLooksXml = !sitemap?.body || /<(sitemapindex|urlset)\b/i.test(sitemap.body);
	if (robotsOk && sitemapOk && sitemapLooksXml) {
		return { ...base, status: "ok", summary: "robots.txt and sitemap.xml both respond with HTTP 200." };
	}
	const problems: string[] = [];
	if (!robotsOk) problems.push(`robots.txt: ${describeProbe(robots)}`);
	if (!sitemapOk) problems.push(`sitemap.xml: ${describeProbe(sitemap)}`);
	else if (!sitemapLooksXml) problems.push("sitemap.xml doesn't look like a sitemap (no <sitemapindex> or <urlset>)");
	return { ...base, status: "error", summary: `Problem reaching the storefront — ${problems.join("; ")}.` };
}

function checkRobotsNotBlocking(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "robots-not-blocking",
		group: "crawling",
		title: "robots.txt allows search engines",
		whyItMatters: "A “Disallow: /” rule for all crawlers removes the entire shop from Google and Bing within days.",
		steps: [
			"Open Admin → Settings → Store Identity & SEO → Crawl policy.",
			"Remove any line that is just “/” from the disallow list (keep private paths like /admin, /account, /checkout, /cart) and Save.",
			`Open ${input.siteUrl}/robots.txt and confirm there is no “Disallow: /” under “User-agent: *”. If it is still there, the rule comes from your host or a proxy — remove it there.`,
			"In Search Console, use URL Inspection → Request indexing on the home page and a category once fixed.",
		],
		links: [{ label: "Crawl policy", href: ADMIN.seo }, siteLink(input.siteUrl, "/robots.txt", "Open robots.txt")],
	};
	const adminBlocks = (input.seo.robotsDisallow ?? []).some((path) => path.trim() === "/" || path.trim() === "/*");
	if (adminBlocks) {
		return { ...base, status: "error", summary: "The admin crawl policy disallows “/” — the whole storefront is blocked for every crawler." };
	}
	const robots = input.probes.robots;
	if (robots?.body && probeOk(robots) && robotsBlocksEverything(robots.body)) {
		return { ...base, status: "error", summary: "The live robots.txt has “Disallow: /” for all crawlers (User-agent: *) — the site is blocked." };
	}
	if (!probeOk(robots)) {
		return {
			...base,
			status: "warning",
			summary: `Admin crawl policy is fine, but the live robots.txt couldn't be read (${describeProbe(robots)}).`,
		};
	}
	return { ...base, status: "ok", summary: "No site-wide Disallow rule — crawlers can reach the storefront." };
}

function checkLlmsTxt(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "llms-txt",
		group: "crawling",
		title: "llms.txt (AI assistant index)",
		whyItMatters: "llms.txt gives ChatGPT, Perplexity, Claude and Gemini a clean summary of the store, policies and catalog so they can answer and cite you accurately.",
		steps: [
			`Open ${input.siteUrl}/llms.txt — it should list the store name, contact details, policies and categories.`,
			"If it fails, confirm the storefront is deployed and reachable (see “robots.txt and sitemap are reachable”).",
			"Fill in the store name, phone, address and hours in Admin → Settings → Store Identity & SEO — llms.txt is rebuilt from them.",
		],
		links: [siteLink(input.siteUrl, "/llms.txt", "Open llms.txt"), { label: "Store identity", href: ADMIN.seo }],
	};
	const probe = input.probes.llms;
	if (!probe) return probeSkippedCheck(base, input, "llms.txt");
	if (probeOk(probe)) return { ...base, status: "ok", summary: "llms.txt responds with HTTP 200." };
	return { ...base, status: "warning", summary: `llms.txt is not reachable (${describeProbe(probe)}).` };
}

function checkIndexNow(input: SeoHealthInput): SeoHealthCheck {
	const keyUrl = `${input.siteUrl}${INDEXNOW_KEY_PATH}`;
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "indexnow",
		group: "crawling",
		title: "IndexNow instant indexing",
		whyItMatters:
			"With IndexNow, every product or category save tells Bing, Yandex, Seznam and Naver right away, so price and stock changes show up in hours instead of weeks. (Google ignores IndexNow and uses the sitemap.)",
		steps: [
			"Generate a key: any 8–128 characters of letters, digits and dashes (a UUID works).",
			"Set INDEXNOW_KEY to the same value on BOTH the storefront and the admin deployments, then redeploy both.",
			`Open ${keyUrl} — it must show exactly the key.`,
			"Save any product in the admin; Bing Webmaster Tools → IndexNow shows the submitted URLs.",
		],
		links: [siteLink(input.siteUrl, INDEXNOW_KEY_PATH, "Open key file"), { label: "About IndexNow", href: SEO_HEALTH_EXTERNAL.indexNow, external: true }],
	};
	if (input.env.indexNowKeyInvalid) {
		return { ...base, status: "error", summary: "INDEXNOW_KEY is set on the admin but isn't a valid key (8–128 of A–Z, a–z, 0–9, “-”), so no pings are sent." };
	}
	const key = input.env.indexNowKey;
	if (!key) {
		return { ...base, status: "warning", summary: "INDEXNOW_KEY is not set on the admin, so product and category changes are not pushed to Bing and other IndexNow engines." };
	}
	const probe = input.probes.indexNowKey;
	if (!probe) return probeSkippedCheck(base, input, "The IndexNow key file");
	if (!probeOk(probe)) {
		return {
			...base,
			status: "error",
			summary: `INDEXNOW_KEY is set on the admin, but ${keyUrl} returns ${describeProbe(probe)} — set the same key on the storefront and redeploy. Engines reject pings until the key file matches.`,
		};
	}
	if ((probe.body ?? "").trim() !== key) {
		return { ...base, status: "error", summary: "The storefront key file doesn't match the admin's INDEXNOW_KEY — the two deployments have different keys." };
	}
	return { ...base, status: "ok", summary: "INDEXNOW_KEY is set and the storefront key file matches." };
}

function checkProductIndexing(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "products-noindex",
		group: "crawling",
		title: "Products hidden from search",
		whyItMatters: "Products marked noindex, or with a custom canonical URL, are left out of the sitemap and Google won't show them — fine when intentional, costly when forgotten.",
		steps: [
			"Open each product below → SEO panel.",
			"Turn off “noindex” unless the product should stay out of search (e.g. a duplicate listing).",
			"Clear the canonical URL override unless the product really duplicates another page — it is excluded from the sitemap while set.",
		],
		links: [{ label: "Products", href: ADMIN.products }],
	};
	if (!input.products) return unavailable(base.id, base.group, base.title, "products", base.links);
	const siteUrl = input.siteUrl.replace(/\/$/, "");
	const flagged = input.products.filter((row) => row.noindex || filled(row.canonicalUrl));
	if (flagged.length === 0) return { ...base, status: "ok", summary: "No active product is noindexed or canonicalised elsewhere.", count: 0 };
	const noindex = flagged.filter((row) => row.noindex).length;
	const foreign = flagged.filter((row) => {
		if (!filled(row.canonicalUrl)) return false;
		const self = `/${row.categorySlug}/${row.slug}`;
		const value = row.canonicalUrl!.trim().replace(/\/$/, "");
		return value !== self && value !== `${siteUrl}${self}`;
	}).length;
	const custom = flagged.filter((row) => filled(row.canonicalUrl)).length;
	const parts = [
		noindex > 0 ? `${plural(noindex, "product")} marked noindex` : "",
		custom > 0 ? `${plural(custom, "product")} with a custom canonical URL${foreign > 0 ? ` (${foreign} pointing to another page)` : ""}` : "",
	].filter(Boolean);
	return {
		...base,
		status: "warning",
		summary: `${parts.join("; ")} — excluded from the sitemap.`,
		count: flagged.length,
		sampleItems: samplesOf(flagged, productSample("seo")),
	};
}

function checkIntentSurfaces(input: SeoHealthInput): SeoHealthCheck {
	const stats = input.intentSurfaces;
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "intent-surfaces",
		group: "crawling",
		title: "Brand + condition landing pages",
		whyItMatters: `Pages like “Samsung, Grade A” rank for high-intent searches, but only when they have at least ${stats?.minProducts ?? 2} products and ${stats?.minInStockVariants ?? 3} in-stock variants — thinner pages stay noindex to avoid thin-content penalties.`,
		steps: [
			"Stock more products / variants for the brand + grade combinations listed below to push them over the threshold.",
			"Press “Run SEO Reconcile Now” in Admin → Settings → Store Identity & SEO (the daily seo-reconcile job does this automatically).",
			"If the counts never change, check that the seo-reconcile cron job is scheduled (see “Scheduled jobs”).",
		],
		links: [
			{ label: "SEO settings (reconcile)", href: ADMIN.seo },
			{ label: "Products", href: ADMIN.products },
		],
	};
	if (!stats) return unavailable(base.id, base.group, base.title, "landing-page stats", base.links);
	if (stats.total === 0) {
		const hasCatalog = (input.products?.length ?? 0) > 0;
		return {
			...base,
			status: hasCatalog ? "warning" : "ok",
			summary: hasCatalog
				? "No brand + condition landing pages have been computed yet — run the SEO reconcile."
				: "No landing pages yet — they appear once the catalog has products.",
			count: 0,
		};
	}
	const below = stats.total - stats.indexable;
	const sampleItems = stats.samples.slice(0, SEO_HEALTH_THRESHOLDS.sampleLimit).map((row) => ({
		label: `${row.categorySlug} · ${row.brandSlug} · ${row.gradeSlug} — ${plural(row.productCount, "product")}, ${row.inStockVariantCount} in stock`,
		href: `/products?brand=${encodeURIComponent(row.brandSlug)}&grade=${encodeURIComponent(row.gradeSlug)}`,
	}));
	if (stats.indexable === 0) {
		return { ...base, status: "warning", summary: `None of ${plural(stats.total, "landing page")} meets the indexing threshold yet.`, count: below, sampleItems };
	}
	return {
		...base,
		status: "ok",
		summary: `${stats.indexable} of ${plural(stats.total, "landing page")} are indexable${below > 0 ? `; ${below} below the threshold (kept noindex on purpose)` : ""}.`,
		count: below,
		sampleItems: below > 0 ? sampleItems : undefined,
	};
}

// ─── Local business ───────────────────────────────────────────────────────

function checkBusinessNap(input: SeoHealthInput): SeoHealthCheck {
	const { store, seo } = input;
	const missing: string[] = [];
	if (!filled(store.siteName)) missing.push("store name");
	if (!filled(store.storeAddressLine1)) missing.push("street address");
	if (!filled(seo.city)) missing.push("city");
	if (!filled(store.supportPhone) && !filled(store.whatsappNumber)) missing.push("phone");
	if (!filled(store.storeHours)) missing.push("opening hours");
	if (!seo.geo) missing.push("map pin (latitude / longitude)");
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "business-nap",
		group: "local",
		title: "Business name, address & phone (LocalBusiness)",
		whyItMatters:
			"Google shows the shop in Maps and the local pack only when the name, address and phone on the site match the Business Profile exactly; the store schema is only emitted with a street address.",
		steps: [
			"Admin → Settings → Store Identity & SEO → Physical Location & Contact: fill in the phone, street address (shop number + street) and opening hours.",
			"Same page → Local SEO: city, province, postal code, and latitude / longitude copied from your Google Maps pin. Leave a field blank rather than guess.",
			"Set Business type to “Mobile phone store”.",
			"Use exactly the same name, address and phone on Google Business Profile, Facebook, Instagram and directories.",
			`Validate a page with Google's Rich Results Test (${SEO_HEALTH_EXTERNAL.richResultsTest}).`,
		],
		links: [
			{ label: "Location & Local SEO", href: ADMIN.seo },
			{ label: "Rich Results Test", href: SEO_HEALTH_EXTERNAL.richResultsTest, external: true },
		],
	};
	if (missing.length === 0) return { ...base, status: "ok", summary: "Name, street, city, phone, hours and map pin are all set.", count: 0 };
	const blocking = !filled(store.storeAddressLine1) || (!filled(store.supportPhone) && !filled(store.whatsappNumber));
	return { ...base, status: blocking ? "error" : "warning", summary: `Missing: ${missing.join(", ")}.`, count: missing.length };
}

function checkGoogleBusinessProfile(input: SeoHealthInput): SeoHealthCheck {
	const url = input.store.googleBusinessProfileUrl;
	const has = isHttpUrl(url);
	return {
		id: "google-business-profile",
		group: "local",
		title: "Google Business Profile",
		status: has ? "ok" : "warning",
		summary: has ? "A Google Business Profile link is saved and listed in the Organization sameAs." : "No Google Business Profile link is saved.",
		whyItMatters: "A verified Business Profile is what puts the shop on Google Maps and in “phone shop near me” results; linking it from the site ties the two together.",
		steps: [
			"Open Google Business Profile and create or claim the shop (category: Mobile phone shop). Google verifies by postcard, phone or video.",
			"Use the name, address and phone EXACTLY as they appear on the storefront, and the same opening hours.",
			"Add photos of the shop front and counter, the website URL and your WhatsApp number.",
			"In the profile click Share, copy the link and paste it into Admin → Settings → Store Identity & SEO → Google Business Profile URL; paste the Maps share link into Google Maps store link.",
			"Ask happy customers for reviews — reply to every review.",
		],
		links: [
			{ label: "Social profile links", href: ADMIN.seo },
			{ label: "Google Business Profile", href: SEO_HEALTH_EXTERNAL.businessProfile, external: true },
		],
	};
}

function checkSocialProfiles(input: SeoHealthInput): SeoHealthCheck {
	const { store } = input;
	const socials = [store.socialFacebook, store.socialInstagram, store.socialTiktok, store.socialYoutube].filter(isHttpUrl);
	const hasMap = isHttpUrl(store.socialGoogleMaps);
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "social-profiles",
		group: "local",
		title: "Social profiles & Maps link",
		whyItMatters:
			"Social profile links become the Organization sameAs in structured data, which helps Google connect the brand's profiles into one knowledge panel; the Maps link becomes hasMap.",
		steps: [
			"Admin → Settings → Store Identity & SEO → Social Profiles: paste the full https:// URL of each profile you actually use.",
			"Paste the Google Maps share link of the shop into “Google Maps store link”.",
			"Make sure every profile shows the same name, address and phone as the storefront.",
		],
		links: [{ label: "Social profiles", href: ADMIN.seo }],
	};
	if (socials.length === 0) return { ...base, status: "warning", summary: `No social profile links are set${hasMap ? "" : ", and no Google Maps link"}.`, count: 0 };
	if (!hasMap) return { ...base, status: "warning", summary: `${plural(socials.length, "social profile")} set, but no Google Maps store link.`, count: socials.length };
	return { ...base, status: "ok", summary: `${plural(socials.length, "social profile")} and a Google Maps link are set.`, count: socials.length };
}

function checkBrandLogo(input: SeoHealthInput): SeoHealthCheck {
	const has = filled(input.store.brandLogoLight) || filled(input.store.brandLogoDark);
	return {
		id: "brand-logo",
		group: "local",
		title: "Brand logo",
		status: has ? "ok" : "warning",
		summary: has ? "A brand logo is uploaded and used as the Organization logo." : "No brand logo is uploaded — structured data falls back to the social image.",
		whyItMatters: "Google can show your logo in search results and the knowledge panel only when the site declares one.",
		steps: [
			"Admin → Settings → Store Identity & SEO → Storefront Identity: upload the logo for light surfaces (a square or wide PNG/SVG, at least 112×112 px).",
			"Save, then check a page in the Rich Results Test (Organization → logo).",
		],
		links: [{ label: "Brand logos", href: ADMIN.seo }],
	};
}

// ─── Content quality ──────────────────────────────────────────────────────

function checkMetaDefaults(input: SeoHealthInput): SeoHealthCheck {
	const problems: string[] = [];
	if (!input.seo.titleTemplate.includes("{title}")) problems.push("the title template has no {title} placeholder");
	if (!filled(input.seo.defaultDescription)) problems.push("no default meta description");
	return {
		id: "meta-defaults",
		group: "content",
		title: "Title template & default description",
		status: problems.length === 0 ? "ok" : "warning",
		summary: problems.length === 0 ? `Title template “${input.seo.titleTemplate}” and a default description are set.` : `Problem: ${problems.join("; ")}.`,
		whyItMatters: "The template decides how every page title reads in Google; the default description is used for pages without their own.",
		steps: [
			"Admin → Settings → Store Identity & SEO → Metadata defaults.",
			"Keep the template like “{title} | {storeName}” (it must contain {title}).",
			"Write a 120–160 character default description: what you sell, where, and why buy here.",
		],
		links: [{ label: "Metadata defaults", href: ADMIN.seo }],
	};
}

function checkOgImage(input: SeoHealthInput): SeoHealthCheck {
	const og = input.seo.ogImageDefault;
	const { ogMinWidth, ogMinHeight } = SEO_HEALTH_THRESHOLDS;
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "og-image",
		group: "content",
		title: "Default social share image",
		whyItMatters: "WhatsApp, Facebook and X show this image when a page without its own photo is shared; too small and it renders as a tiny thumbnail or not at all.",
		steps: [
			`Design a ${ogMinWidth}×${ogMinHeight} px image (logo + shop name + what you sell) — keep text away from the edges.`,
			"Upload it in Admin → Settings → Store Identity & SEO → Metadata defaults → Default social image, then Save.",
		],
		links: [{ label: "Default social image", href: ADMIN.seo }],
	};
	if (!og || (!filled(og.url) && !og.width)) return { ...base, status: "warning", summary: "No default social share image is uploaded." };
	if (og.width && og.height && (og.width < ogMinWidth || og.height < ogMinHeight)) {
		return { ...base, status: "warning", summary: `The default share image is ${og.width}×${og.height} px — below the recommended ${ogMinWidth}×${ogMinHeight}.` };
	}
	return { ...base, status: "ok", summary: og.width && og.height ? `Default share image is ${og.width}×${og.height} px.` : "A default share image is uploaded." };
}

function checkCategoryIntro(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "category-intro",
		group: "content",
		title: "Category intro copy",
		whyItMatters:
			"The summary and bullets are the visible intro under each category heading — without them the page is just a product grid, which ranks poorly for “used iPhone in <city>” style searches.",
		steps: [
			"Admin → Catalog → open the category → Content.",
			"Summary: 1–2 sentences (120–160 characters reads best, also used as the meta description): what you sell here and why buy from you.",
			"Bullets (4–6): grading/inspection, warranty, PTA status (phones), delivery & COD, returns.",
		],
		links: [{ label: "Categories", href: ADMIN.categories }],
	};
	if (!input.categories) return unavailable(base.id, base.group, base.title, "categories", base.links);
	const missing = input.categories.filter((row) => !filled(row.summary) || row.bulletCount === 0);
	if (missing.length === 0)
		return { ...base, status: "ok", summary: `All ${plural(input.categories.length, "active category", "active categories")} have an intro and bullets.`, count: 0 };
	return {
		...base,
		status: "warning",
		summary: `${plural(missing.length, "category", "categories")} missing a summary or bullets.`,
		count: missing.length,
		sampleItems: samplesOf(missing, categorySample),
	};
}

function checkCategoryFaqs(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "category-faqs",
		group: "content",
		title: "Category FAQs",
		whyItMatters: "Real customer questions on the category page answer the long-tail searches people type (and AI assistants quote) and are marked up as FAQPage.",
		steps: [
			"Admin → Catalog → open the category → SEO → FAQs.",
			"Add 4–8 real questions, e.g. “Are these phones PTA approved?”, “What does Grade A mean?”, “Is there a warranty on used phones?”, “Can I pay cash on delivery?”, “Do you take trade-ins?”.",
			"Answers must be true — they are shown on the page.",
		],
		links: [{ label: "Categories", href: ADMIN.categories }],
	};
	if (!input.categories) return unavailable(base.id, base.group, base.title, "categories", base.links);
	const missing = input.categories.filter((row) => row.faqCount === 0);
	if (missing.length === 0) return { ...base, status: "ok", summary: "Every active category has FAQs.", count: 0 };
	return {
		...base,
		status: "warning",
		summary: `${plural(missing.length, "category", "categories")} without FAQs.`,
		count: missing.length,
		sampleItems: samplesOf(missing, categorySample),
	};
}

function checkCategorySeoMeta(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "category-seo-meta",
		group: "content",
		title: "Category SEO title & description",
		whyItMatters:
			"Categories are the pages most likely to rank; an explicit title and description let you target the exact phrase buyers search for instead of the auto-generated one.",
		steps: [
			"Admin → Catalog → open the category → SEO.",
			"Title (50–60 characters): e.g. “Used iPhones in <city> — PTA Approved, Warranty”.",
			"Description (120–160 characters): what's in stock, grades, warranty and delivery.",
		],
		links: [{ label: "Categories", href: ADMIN.categories }],
	};
	if (!input.categories) return unavailable(base.id, base.group, base.title, "categories", base.links);
	const missing = input.categories.filter((row) => !filled(row.seoTitle) || !filled(row.seoDescription));
	if (missing.length === 0) return { ...base, status: "ok", summary: "Every active category has its own SEO title and description.", count: 0 };
	return {
		...base,
		status: "warning",
		summary: `${plural(missing.length, "category", "categories")} using the auto-generated SEO title or description.`,
		count: missing.length,
		sampleItems: samplesOf(missing, categorySample),
	};
}

function checkProductImages(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "product-images",
		group: "content",
		title: "Products without photos",
		whyItMatters: "The first photo is the search / Shopping thumbnail and the page's main image; products without one are rejected by Merchant Center and rarely clicked.",
		steps: ["Open each product below → Details → upload real photos (3+ per product; the first is the hero).", "Save — the feed and sitemap pick them up automatically."],
		links: [{ label: "Products missing photos", href: ADMIN.productsWithoutPhotos }],
	};
	if (!input.products) return unavailable(base.id, base.group, base.title, "products", base.links);
	const missing = input.products.filter((row) => row.imageAlts.length === 0);
	if (missing.length === 0) return { ...base, status: "ok", summary: "Every active product has at least one photo.", count: 0 };
	return {
		...base,
		status: "error",
		summary: `${plural(missing.length, "active product")} without any photo.`,
		count: missing.length,
		sampleItems: samplesOf(missing, productSample("details")),
	};
}

function checkProductImageSize(input: SeoHealthInput): SeoHealthCheck {
	const min = SEO_HEALTH_THRESHOLDS.productHeroMinSide;
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "product-image-size",
		group: "content",
		title: "Hero photo resolution",
		whyItMatters: `Google recommends product images of at least ${min}×${min} px; small hero photos look blurry in Shopping, Discover and on the product page.`,
		steps: [`Re-shoot or re-export the first photo at ${min} px or more on the short side (1200+ is ideal).`, "Replace it in the product's Details → Photos and Save."],
		links: [{ label: "Products", href: ADMIN.products }],
	};
	if (!input.products) return unavailable(base.id, base.group, base.title, "products", base.links);
	const small = input.products.filter((row) => {
		const w = row.hero?.width;
		const h = row.hero?.height;
		if (!w || !h) return false;
		return Math.min(w, h) < min;
	});
	if (small.length === 0) return { ...base, status: "ok", summary: `Hero photos with known dimensions are at least ${min} px on the short side.`, count: 0 };
	return {
		...base,
		status: "warning",
		summary: `${plural(small.length, "product")} with a hero photo under ${min} px.`,
		count: small.length,
		sampleItems: samplesOf(small, (row) => ({ label: `${productLabel(row)} (${row.hero?.width}×${row.hero?.height})`, href: seoHealthProductHref(row.id, "details") })),
	};
}

function checkProductImageAlt(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "product-image-alt",
		group: "content",
		title: "Photo alt text",
		whyItMatters:
			"Alt text is how Google Images and screen readers understand a photo. The storefront writes a fallback (brand + model + grade), but a specific alt (“back glass scratch, bottom left”) ranks and converts better.",
		steps: ["Open each product below → Details → Photos.", "Give each photo a short description of what it shows — not a filename like IMG_1234.jpg.", "Save."],
		links: [{ label: "Products", href: ADMIN.products }],
	};
	if (!input.products) return unavailable(base.id, base.group, base.title, "products", base.links);
	let imageCount = 0;
	const flagged = input.products.filter((row) => {
		const weak = row.imageAlts.filter(isWeakImageAlt).length;
		imageCount += weak;
		return weak > 0;
	});
	if (flagged.length === 0) return { ...base, status: "ok", summary: "Every product photo has descriptive alt text.", count: 0 };
	return {
		...base,
		status: "warning",
		summary: `${plural(imageCount, "photo")} on ${plural(flagged.length, "product")} have empty or filename-style alt text (the storefront uses a generic fallback).`,
		count: flagged.length,
		sampleItems: samplesOf(flagged, productSample("details")),
	};
}

function checkProductSeoDescription(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "product-seo-description",
		group: "content",
		title: "Product meta descriptions",
		whyItMatters:
			"Products have no free-text description field, so the stored SEO description is the copy Google shows under the title; without it the storefront builds a generic one at request time.",
		steps: [
			"Open each product below → SEO panel and press “Regenerate” to store the formula title and description.",
			"Or write a 120–160 character description yourself (model, storage, condition, warranty, PTA status) and Save.",
		],
		links: [{ label: "Products", href: ADMIN.products }],
	};
	if (!input.products) return unavailable(base.id, base.group, base.title, "products", base.links);
	const missing = input.products.filter((row) => !filled(row.seoDescription));
	if (missing.length === 0) return { ...base, status: "ok", summary: "Every active product has a stored meta description.", count: 0 };
	return {
		...base,
		status: "warning",
		summary: `${plural(missing.length, "product")} without a stored meta description.`,
		count: missing.length,
		sampleItems: samplesOf(missing, productSample("seo")),
	};
}

function checkProductShortTitles(input: SeoHealthInput): SeoHealthCheck {
	const min = SEO_HEALTH_THRESHOLDS.productTitleMinLength;
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "product-short-titles",
		group: "content",
		title: "Very short product titles",
		whyItMatters: "Titles like “A52” say too little to rank or to earn a click; buyers search the full model, storage and condition.",
		steps: [
			"Open each product below → Details and use the full model name (e.g. “Galaxy A52 128GB”) — don't repeat the brand if it's already prefixed.",
			"Or set an SEO title in the product's SEO panel.",
		],
		links: [{ label: "Products", href: ADMIN.products }],
	};
	if (!input.products) return unavailable(base.id, base.group, base.title, "products", base.links);
	const short = input.products.filter((row) => (filled(row.seoTitle) ? row.seoTitle!.trim() : productLabel(row)).length < min);
	if (short.length === 0) return { ...base, status: "ok", summary: `Every product title is at least ${min} characters.`, count: 0 };
	return {
		...base,
		status: "warning",
		summary: `${plural(short.length, "product")} with a title under ${min} characters.`,
		count: short.length,
		sampleItems: samplesOf(short, productSample("details")),
	};
}

function duplicateGroups(rows: readonly SeoHealthProductRow[], pick: (row: SeoHealthProductRow) => string | undefined): Array<{ text: string; rows: SeoHealthProductRow[] }> {
	const map = new Map<string, { text: string; rows: SeoHealthProductRow[] }>();
	for (const row of rows) {
		const raw = pick(row);
		if (!filled(raw)) continue;
		const key = normaliseText(raw!);
		const entry = map.get(key) ?? { text: raw!.trim(), rows: [] };
		entry.rows.push(row);
		map.set(key, entry);
	}
	return Array.from(map.values())
		.filter((group) => group.rows.length > 1)
		.sort((a, b) => b.rows.length - a.rows.length);
}

function checkDuplicates(input: SeoHealthInput, kind: "title" | "description"): SeoHealthCheck {
	const isTitle = kind === "title";
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: isTitle ? "duplicate-titles" : "duplicate-descriptions",
		group: "content",
		title: isTitle ? "Duplicate product SEO titles" : "Duplicate product meta descriptions",
		whyItMatters: isTitle
			? "When several products share one title Google treats them as duplicates and shows only one — the others disappear from results."
			: "Identical descriptions make products look like duplicates and Google rewrites the snippet, usually worse.",
		steps: [
			"Open the products listed below → SEO.",
			isTitle ? "Make each title unique with what differs: storage, colour, grade or PTA status." : "Mention what's unique: storage, colour, condition, warranty.",
			"Or press “Regenerate” in the SEO panel — the formula adds the distinguishing attributes automatically.",
		],
		links: [{ label: "Products", href: ADMIN.products }],
	};
	if (!input.products) return unavailable(base.id, base.group, base.title, "products", base.links);
	const groups = duplicateGroups(input.products, (row) => (isTitle ? row.seoTitle : row.seoDescription));
	if (groups.length === 0) return { ...base, status: "ok", summary: `No two products share the same stored ${isTitle ? "SEO title" : "meta description"}.`, count: 0 };
	const affected = groups.reduce((sum, group) => sum + group.rows.length, 0);
	return {
		...base,
		status: "warning",
		summary: `${plural(groups.length, "group")} of duplicates covering ${plural(affected, "product")}.`,
		count: groups.length,
		sampleItems: groups.slice(0, SEO_HEALTH_THRESHOLDS.sampleLimit).map((group) => {
			const text = group.text.length > 70 ? `${group.text.slice(0, 69)}…` : group.text;
			return { label: `“${text}” — ${group.rows.length} products (e.g. ${productLabel(group.rows[0])})`, href: seoHealthProductHref(group.rows[0].id, "seo") };
		}),
	};
}

const POLICY_LABELS: Record<SeoHealthPolicySlug, string> = {
	privacy: "Privacy policy",
	returns: "Returns & refunds",
	shipping: "Shipping & delivery",
	terms: "Terms & conditions",
};

const REQUIRED_POLICIES: SeoHealthPolicySlug[] = ["privacy", "returns", "shipping"];

function checkPolicyPages(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "policy-pages",
		group: "content",
		title: "Privacy, returns & shipping pages",
		whyItMatters: "Google Merchant Center requires reachable return and shipping policies, and visible policies are a trust signal for both shoppers and search quality raters.",
		steps: [
			"Admin → Settings → Policies & Guarantees: fill in the privacy, returns and shipping policies (templates can use {{moneybackDays}} etc.).",
			"Open each policy page on the storefront and read it once as a customer.",
			"In Merchant Center, set shipping and returns to the same values (delivery fee, free-delivery threshold, moneyback days).",
		],
		links: [
			{ label: "Policies", href: ADMIN.policies },
			{ label: "Merchant Center", href: SEO_HEALTH_EXTERNAL.merchantCenter, external: true },
		],
	};
	const empty = REQUIRED_POLICIES.filter((slug) => input.policies[slug] === false);
	const pages = input.probes.policyPages ?? {};
	const broken = REQUIRED_POLICIES.filter((slug) => pages[slug] && !probeOk(pages[slug]));
	const links = [
		...base.links,
		...REQUIRED_POLICIES.filter((slug) => pages[slug]).map((slug) => siteLink(input.siteUrl, `/policies/${slug}`, `Open ${POLICY_LABELS[slug].toLowerCase()}`)),
	];
	if (empty.length > 0) {
		return { ...base, links, status: "error", summary: `Empty: ${empty.map((slug) => POLICY_LABELS[slug]).join(", ")}.`, count: empty.length };
	}
	if (broken.length > 0) {
		return {
			...base,
			links,
			status: "warning",
			summary: `Policy text is saved, but these pages don't load on the storefront: ${broken.map((slug) => `${POLICY_LABELS[slug]} (${describeProbe(pages[slug])})`).join(", ")}.`,
			count: broken.length,
		};
	}
	const known = REQUIRED_POLICIES.filter((slug) => input.policies[slug] === true).length;
	if (known === 0) return { ...base, links, status: "warning", summary: "Couldn't confirm the policy documents — review them in Policies & Guarantees.", manual: true };
	return { ...base, links, status: "ok", summary: "Privacy, returns and shipping policies have content." };
}

// ─── Feeds ────────────────────────────────────────────────────────────────

function checkMerchantFeedToken(input: SeoHealthInput): SeoHealthCheck {
	const set = input.env.merchantFeedTokenSet;
	return {
		id: "merchant-feed-token",
		group: "feeds",
		title: "Shopping feed access token",
		status: set ? "ok" : "warning",
		summary: set
			? "MERCHANT_FEED_TOKEN is set — the feed only answers requests that carry it."
			: "MERCHANT_FEED_TOKEN is not set — anyone can download the full product feed, including competitors' scrapers.",
		whyItMatters: "The feed lists every in-stock variant with its price; a token keeps it for Google, Meta and TikTok only.",
		steps: [
			"Generate a long random string and set MERCHANT_FEED_TOKEN to it on BOTH the storefront and admin deployments, then redeploy.",
			`In Merchant Center (and Meta / TikTok catalogs) change the feed URL to ${input.siteUrl}/api/feeds/merchant?token=<your token>.`,
		],
		links: [{ label: "Merchant Center", href: SEO_HEALTH_EXTERNAL.merchantCenter, external: true }],
	};
}

function checkMerchantFeed(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "merchant-feed",
		group: "feeds",
		title: "Google Merchant Center feed",
		whyItMatters: "The feed powers free Shopping listings and the product cards in Google search; an empty or broken feed removes every product from Shopping.",
		steps: [
			`Merchant Center → Products → Add feed → Scheduled fetch → ${input.siteUrl}/api/feeds/merchant${input.env.merchantFeedTokenSet ? "?token=<MERCHANT_FEED_TOKEN>" : ""}, daily.`,
			"Set shipping and returns in Merchant Center to match the storefront (delivery fee, free-delivery threshold, moneyback days).",
			"Link Merchant Center to Search Console for free listings.",
			"Check Diagnostics monthly and fix disapproved items at the source (product data), not in the feed.",
		],
		links: [
			{ label: "Merchant Center", href: SEO_HEALTH_EXTERNAL.merchantCenter, external: true },
			{ label: "Products", href: ADMIN.products },
		],
	};
	const probe = input.probes.merchantFeed;
	if (!probe) return probeSkippedCheck(base, input, "The shopping feed");
	if (probe.status === 401) {
		return { ...base, status: "error", summary: "The feed rejected the admin's token (HTTP 401) — MERCHANT_FEED_TOKEN differs between the admin and storefront." };
	}
	if (!probeOk(probe)) return { ...base, status: "error", summary: `The feed is not reachable (${describeProbe(probe)}).` };
	const items = probe.itemCount ?? 0;
	if (items === 0) {
		return { ...base, status: "error", summary: "The feed loads but lists 0 items — only active products with in-stock variants and a photo are included.", count: 0 };
	}
	return { ...base, status: "ok", summary: `The feed responds with ${plural(items, "item")}.`, count: items };
}

// ─── Operations ───────────────────────────────────────────────────────────

function checkRevalidate(input: SeoHealthInput): SeoHealthCheck {
	const set = input.env.revalidateSecretSet;
	const urlUsable = input.siteUrlSource !== "fallback";
	const ok = set && urlUsable;
	return {
		id: "revalidate",
		group: "operations",
		title: "Admin edits reach the storefront",
		status: ok ? "ok" : "warning",
		summary: ok
			? `REVALIDATE_SECRET is set; saves refresh the storefront cache at ${input.siteUrl}/api/revalidate.`
			: !set
				? "REVALIDATE_SECRET is not set on the admin — product, price and SEO edits only appear on the storefront after its cache expires (up to an hour)."
				: "REVALIDATE_SECRET is set but no storefront URL is configured, so the refresh webhook has nowhere to go.",
		whyItMatters: "Search engines and feeds read the storefront; stale pages mean crawlers see old prices, titles and stock.",
		steps: [
			"Generate a long random string and set REVALIDATE_SECRET to it on BOTH the storefront and admin deployments, then redeploy both.",
			"Make sure the canonical storefront URL is set (Admin → Settings → Store Identity & SEO).",
			"Edit a product name, save, and reload the product page on the storefront — the change should show within seconds.",
		],
		links: [{ label: "Site URL settings", href: ADMIN.seo }],
	};
}

function checkCron(input: SeoHealthInput): SeoHealthCheck {
	const base: Omit<SeoHealthCheck, "status" | "summary"> = {
		id: "cron",
		group: "operations",
		title: "Scheduled jobs (SEO reconcile)",
		whyItMatters: "The daily seo-reconcile job refreshes which brand + condition pages are indexable and the sitemap; without it landing pages drift out of date.",
		steps: [
			"Set CRON_SECRET on the storefront deployment (the admin can't see storefront env vars).",
			"Schedule GET /api/cron/seo-reconcile and /api/cron/loyalty-expiry daily and /api/cron/expire-orders hourly with the Bearer CRON_SECRET header — via GitHub Actions (scheduled-jobs.yml), Vercel Cron, or `node scripts/run-cron.mjs <job>` on any scheduler.",
			"Open your scheduler's run history and confirm the last runs succeeded (HTTP 200).",
		],
		links: [{ label: "SEO settings (manual reconcile)", href: ADMIN.seo }],
	};
	const heartbeats = input.cronHeartbeats;
	if (heartbeats && heartbeats.length > 0) {
		const staleMs = SEO_HEALTH_THRESHOLDS.cronStaleHours * 3_600_000;
		const now = Date.parse(input.checkedAt);
		const bad = heartbeats.filter((row) => !row.ok || !row.lastRunAt || now - Date.parse(row.lastRunAt) > staleMs);
		if (bad.length === 0)
			return { ...base, status: "ok", summary: `All ${plural(heartbeats.length, "job")} ran successfully in the last ${SEO_HEALTH_THRESHOLDS.cronStaleHours} hours.` };
		return { ...base, status: "warning", summary: `Stale or failing: ${bad.map((row) => row.job).join(", ")}.`, count: bad.length };
	}
	// No heartbeat model: infer from the reconcile output when possible.
	const last = input.intentSurfaces?.lastCheckedAt ? Date.parse(input.intentSurfaces.lastCheckedAt) : NaN;
	const staleMs = SEO_HEALTH_THRESHOLDS.cronStaleHours * 3_600_000;
	if (Number.isFinite(last) && Date.parse(input.checkedAt) - last > staleMs) {
		const days = Math.floor((Date.parse(input.checkedAt) - last) / 86_400_000);
		return {
			...base,
			status: "warning",
			summary: `Landing-page stats were last refreshed ${days > 0 ? `${plural(days, "day")} ago` : "more than a day ago"} — the daily seo-reconcile job may not be running.`,
		};
	}
	return {
		...base,
		status: "ok",
		manual: true,
		summary: Number.isFinite(last)
			? "Landing-page stats were refreshed within the last day. Job run history isn't recorded in the admin — confirm it in your scheduler."
			: "Job run history isn't recorded in the admin — confirm the jobs in your scheduler's run history.",
	};
}

// ─── Public API ───────────────────────────────────────────────────────────

const STATUS_RANK: Record<SeoHealthStatus, number> = { error: 0, warning: 1, ok: 2 };

export function compareSeoHealthStatus(a: SeoHealthStatus, b: SeoHealthStatus): number {
	return STATUS_RANK[a] - STATUS_RANK[b];
}

export function summarizeSeoHealth(checks: ReadonlyArray<Pick<SeoHealthCheck, "status">>): SeoHealthSummary {
	const counts = { ok: 0, warning: 0, error: 0 };
	for (const check of checks) counts[check.status] += 1;
	const total = checks.length;
	const worstStatus: SeoHealthStatus = counts.error > 0 ? "error" : counts.warning > 0 ? "warning" : "ok";
	const score = total === 0 ? 100 : Math.round(((counts.ok + counts.warning * 0.5) / total) * 100);
	return { ...counts, total, worstStatus, score };
}

/** Failing checks (errors first, then warnings) — for the dashboard card. */
export function topSeoHealthIssues(report: Pick<SeoHealthReport, "checks">, limit = 4): SeoHealthCheck[] {
	return report.checks
		.filter((check) => check.status !== "ok")
		.sort((a, b) => compareSeoHealthStatus(a.status, b.status))
		.slice(0, limit);
}

export function evaluateSeoHealth(input: SeoHealthInput): SeoHealthReport {
	const checks: SeoHealthCheck[] = [
		checkSiteUrl(input),
		checkSearchConsole(input),
		checkBing(input),
		checkStorefrontReachable(input),
		checkRobotsNotBlocking(input),
		checkIndexNow(input),
		checkLlmsTxt(input),
		checkProductIndexing(input),
		checkIntentSurfaces(input),
		checkBusinessNap(input),
		checkGoogleBusinessProfile(input),
		checkSocialProfiles(input),
		checkBrandLogo(input),
		checkMetaDefaults(input),
		checkOgImage(input),
		checkCategoryIntro(input),
		checkCategoryFaqs(input),
		checkCategorySeoMeta(input),
		checkProductImages(input),
		checkProductImageSize(input),
		checkProductImageAlt(input),
		checkProductSeoDescription(input),
		checkProductShortTitles(input),
		checkDuplicates(input, "title"),
		checkDuplicates(input, "description"),
		checkPolicyPages(input),
		checkMerchantFeedToken(input),
		checkMerchantFeed(input),
		checkRevalidate(input),
		checkCron(input),
	];
	return {
		checkedAt: input.checkedAt,
		siteUrl: input.siteUrl,
		checks,
		summary: summarizeSeoHealth(checks),
	};
}

/** Count `<item>` elements in an RSS / Merchant XML body. */
export function countFeedItems(body: string): number {
	return body.match(/<item[\s>]/gi)?.length ?? 0;
}
