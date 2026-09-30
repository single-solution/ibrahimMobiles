/**
 * Server loader for the SEO health checklist (dashboard card +
 * `/settings/seo-health`). Builds a plain {@link SeoHealthInput} snapshot and
 * hands it to the pure `evaluateSeoHealth` in `@store/shared`.
 *
 * Cost model:
 *   - Mongo: one settings read, one `Setting.find` for the `seo.*` keys, one
 *     projected product aggregation, one category find, one brand find, one
 *     SeoSurface `$facet`. Read-only, projections only.
 *   - HTTP: best-effort probes of the public storefront (robots.txt,
 *     sitemap.xml, llms.txt, IndexNow key file, merchant feed, policy pages).
 *     Each has a short timeout and never throws. Results are memoised per
 *     storefront URL for {@link SEO_HEALTH_PROBE_TTL_MS} so dashboard renders
 *     don't hammer the storefront; the dashboard also reads the whole report
 *     through `loadSeoHealthCached` (`unstable_cache`, 10 min).
 */
import { Brand, Category, connectDB, CronRun, getStoreSettings, KNOWN_CRON_JOBS, Product, SeoSurface, Setting } from "@store/db";
import {
	INDEXNOW_KEY_PATH,
	INTENT_SURFACE_ELIGIBILITY,
	countFeedItems,
	evaluateSeoHealth,
	hasPolicyContent,
	logger,
	readIndexNowKey,
	resolvePublicSiteUrl,
	type SeoHealthCategoryRow,
	type SeoHealthCronHeartbeat,
	type SeoHealthImageInfo,
	type SeoHealthInput,
	type SeoHealthIntentSurfaceStats,
	type SeoHealthPolicySlug,
	type SeoHealthProbe,
	type SeoHealthProbes,
	type SeoHealthProductRow,
	type SeoHealthReport,
	type StoreSettings,
} from "@store/shared";

/** Cache tag for the SEO health report (busted by "Re-check now"). */
export const SEO_HEALTH_CACHE_TAG = "admin-seo-health";
export const SEO_HEALTH_CACHE_TTL_SECONDS = 600;
export const SEO_HEALTH_PROBE_TTL_MS = SEO_HEALTH_CACHE_TTL_SECONDS * 1000;

const PROBE_TIMEOUT_MS = 3_000;
const FEED_PROBE_TIMEOUT_MS = 6_000;
const MAX_BODY_CHARS = 64_000;
const PROBE_USER_AGENT = "StoreAdmin-SeoHealthCheck/1.0 (+admin SEO health check)";
const PROBED_POLICIES: SeoHealthPolicySlug[] = ["privacy", "returns", "shipping"];

const SEO_KEYS = [
	"seo.googleSiteVerification",
	"seo.bingSiteVerification",
	"seo.robotsDisallow",
	"seo.titleTemplate",
	"seo.defaultDescription",
	"seo.ogImageDefault",
	"seo.organization.address",
	"seo.organization.geo",
	"seo.organization.businessType",
] as const;

// ─── Probes ───────────────────────────────────────────────────────────────

interface ProbeOptions {
	readBody?: boolean;
	timeoutMs?: number;
	headers?: Record<string, string>;
}

async function probe(url: string, options: ProbeOptions = {}): Promise<SeoHealthProbe> {
	try {
		const response = await fetch(url, {
			method: "GET",
			cache: "no-store",
			redirect: "follow",
			headers: { "User-Agent": PROBE_USER_AGENT, ...options.headers },
			signal: AbortSignal.timeout(options.timeoutMs ?? PROBE_TIMEOUT_MS),
		});
		if (!options.readBody) {
			await response.body?.cancel().catch(() => undefined);
			return { status: response.status };
		}
		const text = await response.text();
		return { status: response.status, body: text.slice(0, MAX_BODY_CHARS) };
	} catch (error) {
		const name = error instanceof Error ? error.name : "";
		const message = name === "TimeoutError" || name === "AbortError" ? "timed out" : error instanceof Error ? error.message.slice(0, 120) : "request failed";
		return { status: null, error: message };
	}
}

async function probeMerchantFeed(siteUrl: string): Promise<SeoHealthProbe> {
	const token = process.env.MERCHANT_FEED_TOKEN?.trim();
	try {
		const response = await fetch(`${siteUrl}/api/feeds/merchant?format=xml`, {
			cache: "no-store",
			headers: { "User-Agent": PROBE_USER_AGENT, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
			signal: AbortSignal.timeout(FEED_PROBE_TIMEOUT_MS),
		});
		if (!response.ok) {
			await response.body?.cancel().catch(() => undefined);
			return { status: response.status };
		}
		const body = await response.text();
		return { status: response.status, itemCount: countFeedItems(body) };
	} catch (error) {
		const name = error instanceof Error ? error.name : "";
		return { status: null, error: name === "TimeoutError" || name === "AbortError" ? "timed out" : "request failed" };
	}
}

async function runProbes(siteUrl: string, indexNowKey: string | null): Promise<SeoHealthProbes> {
	try {
		new URL(siteUrl);
	} catch {
		return { skippedReason: "the storefront URL is not a valid address" };
	}
	const [robots, sitemap, llms, indexNowKeyProbe, merchantFeed, ...policyProbes] = await Promise.all([
		probe(`${siteUrl}/robots.txt`, { readBody: true }),
		probe(`${siteUrl}/sitemap.xml`, { readBody: true }),
		probe(`${siteUrl}/llms.txt`),
		indexNowKey ? probe(`${siteUrl}${INDEXNOW_KEY_PATH}`, { readBody: true }) : Promise.resolve(undefined),
		probeMerchantFeed(siteUrl),
		...PROBED_POLICIES.map((slug) => probe(`${siteUrl}/policies/${slug}`)),
	]);
	const policyPages: SeoHealthProbes["policyPages"] = {};
	PROBED_POLICIES.forEach((slug, index) => {
		policyPages[slug] = policyProbes[index];
	});
	return {
		robots,
		// Keep only what the checks read — the report is cached as-is.
		sitemap: { ...sitemap, body: sitemap.body?.slice(0, 2_000) },
		llms,
		indexNowKey: indexNowKeyProbe ? { ...indexNowKeyProbe, body: indexNowKeyProbe.body?.slice(0, 200) } : undefined,
		merchantFeed,
		policyPages,
	};
}

interface ProbeMemoEntry {
	at: number;
	key: string;
	promise: Promise<SeoHealthProbes>;
}

const probeMemo = new Map<string, ProbeMemoEntry>();

/** Drop memoised probe results so the next load re-probes the storefront. */
export function clearSeoHealthProbeMemo(): void {
	probeMemo.clear();
}

function loadProbes(siteUrl: string, indexNowKey: string | null, force: boolean): Promise<SeoHealthProbes> {
	const memoKey = `${siteUrl}|${indexNowKey ?? ""}|${process.env.MERCHANT_FEED_TOKEN ? "t" : ""}`;
	const hit = probeMemo.get(siteUrl);
	if (!force && hit && hit.key === memoKey && Date.now() - hit.at < SEO_HEALTH_PROBE_TTL_MS) {
		return hit.promise;
	}
	const promise = runProbes(siteUrl, indexNowKey).catch((error: unknown) => {
		logger.warn({ error }, "seo-health: storefront probes failed");
		return { skippedReason: "the storefront probes failed unexpectedly" } satisfies SeoHealthProbes;
	});
	probeMemo.set(siteUrl, { at: Date.now(), key: memoKey, promise });
	return promise;
}

// ─── Mongo snapshot ───────────────────────────────────────────────────────

function str(value: unknown): string {
	return typeof value === "string" ? value : "";
}

function objField(value: unknown, key: string): unknown {
	return value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
}

function num(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function parseGeo(value: unknown): { latitude: number; longitude: number } | null {
	const latitude = num(objField(value, "latitude"));
	const longitude = num(objField(value, "longitude"));
	return latitude !== undefined && longitude !== undefined ? { latitude, longitude } : null;
}

function parseImage(value: unknown): SeoHealthImageInfo | null {
	const variants = objField(value, "variants");
	const url = str(objField(variants, "detail")) || str(objField(variants, "full"));
	if (!url) return null;
	return { url, width: num(objField(value, "width")), height: num(objField(value, "height")) };
}

interface ProductAggRow {
	_id: unknown;
	name?: string;
	slug?: string;
	brandSlug?: string;
	categorySlug?: string;
	seoTitle?: string;
	seoDescription?: string;
	noindex?: boolean;
	canonicalUrl?: string;
	imageAlts?: unknown[];
	heroWidth?: unknown;
	heroHeight?: unknown;
}

async function loadProductRows(): Promise<SeoHealthProductRow[]> {
	const [rows, brands] = await Promise.all([
		Product.aggregate<ProductAggRow>([
			{ $match: { isActive: true, isArchived: { $ne: true } } },
			{
				$project: {
					name: 1,
					slug: 1,
					brandSlug: 1,
					categorySlug: 1,
					seoTitle: "$seo.title",
					seoDescription: "$seo.description",
					noindex: "$seo.noindex",
					canonicalUrl: "$seo.canonicalUrl",
					imageAlts: { $map: { input: { $ifNull: ["$images", []] }, as: "image", in: { $ifNull: ["$$image.alt", ""] } } },
					heroWidth: { $arrayElemAt: [{ $ifNull: ["$images.width", []] }, 0] },
					heroHeight: { $arrayElemAt: [{ $ifNull: ["$images.height", []] }, 0] },
				},
			},
		]),
		Brand.find({}).select({ slug: 1, name: 1 }).lean<Array<{ slug: string; name: string }>>(),
	]);
	const brandNames = new Map(brands.map((brand) => [brand.slug, brand.name]));
	return rows.map((row) => ({
		id: String(row._id),
		name: str(row.name),
		brandName: brandNames.get(str(row.brandSlug)),
		slug: str(row.slug),
		categorySlug: str(row.categorySlug),
		seoTitle: str(row.seoTitle) || undefined,
		seoDescription: str(row.seoDescription) || undefined,
		noindex: row.noindex === true,
		canonicalUrl: str(row.canonicalUrl) || undefined,
		imageAlts: (row.imageAlts ?? []).map(str),
		hero: { width: num(row.heroWidth), height: num(row.heroHeight) },
	}));
}

interface CategoryLean {
	_id: unknown;
	slug: string;
	label: string;
	content?: { summary?: string; bullets?: unknown[] };
	seo?: { title?: string; description?: string; faqs?: unknown[] };
}

async function loadCategoryRows(): Promise<SeoHealthCategoryRow[]> {
	const rows = await Category.find({ isActive: true })
		.select({ slug: 1, label: 1, "content.summary": 1, "content.bullets": 1, "seo.title": 1, "seo.description": 1, "seo.faqs": 1 })
		.sort({ sortOrder: 1, label: 1 })
		.lean<CategoryLean[]>();
	return rows.map((row) => ({
		id: String(row._id),
		slug: row.slug,
		label: row.label,
		summary: row.content?.summary,
		bulletCount: row.content?.bullets?.length ?? 0,
		faqCount: row.seo?.faqs?.length ?? 0,
		seoTitle: row.seo?.title,
		seoDescription: row.seo?.description,
	}));
}

interface SurfaceFacet {
	total: Array<{ n: number }>;
	indexable: Array<{ n: number }>;
	last: Array<{ at: Date | null }>;
	samples: Array<{ categorySlug: string; brandSlug: string; gradeSlug: string; productCount: number; inStockVariantCount: number }>;
}

async function loadIntentSurfaceStats(): Promise<SeoHealthIntentSurfaceStats> {
	const [facet] = await SeoSurface.aggregate<SurfaceFacet>([
		{
			$facet: {
				total: [{ $count: "n" }],
				indexable: [{ $match: { isIndexable: true } }, { $count: "n" }],
				last: [{ $group: { _id: null, at: { $max: "$lastStockCheckAt" } } }],
				samples: [
					{ $match: { isIndexable: { $ne: true } } },
					{ $sort: { productCount: -1, inStockVariantCount: -1 } },
					{ $limit: 5 },
					{ $project: { _id: 0, categorySlug: 1, brandSlug: 1, gradeSlug: 1, productCount: 1, inStockVariantCount: 1 } },
				],
			},
		},
	]);
	const last = facet?.last[0]?.at;
	return {
		total: facet?.total[0]?.n ?? 0,
		indexable: facet?.indexable[0]?.n ?? 0,
		samples: facet?.samples ?? [],
		lastCheckedAt: last ? new Date(last).toISOString() : null,
		minInStockVariants: INTENT_SURFACE_ELIGIBILITY.minInStockVariants,
		minProducts: INTENT_SURFACE_ELIGIBILITY.minProducts,
	};
}

function siteUrlSource(settings: StoreSettings | null): SeoHealthInput["siteUrlSource"] {
	if (settings?.publicSiteUrl.trim()) return "settings";
	if (process.env.STOREFRONT_BASE_URL?.trim() || process.env.NEXT_PUBLIC_STOREFRONT_URL?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim()) return "env";
	return "fallback";
}

function policyFlags(settings: StoreSettings | null): SeoHealthInput["policies"] {
	if (!settings) return {};
	// Guarded reads: policy fields are owned by another feature and may be renamed.
	const read = (field: string): boolean | undefined => {
		const value = (settings as unknown as Record<string, unknown>)[field];
		return typeof value === "string" ? hasPolicyContent(value) : undefined;
	};
	const flags: SeoHealthInput["policies"] = {};
	const map: Record<SeoHealthPolicySlug, string> = { privacy: "privacyPolicyHtml", returns: "returnPolicyHtml", shipping: "shippingPolicyHtml", terms: "termsPolicyHtml" };
	for (const [slug, field] of Object.entries(map) as Array<[SeoHealthPolicySlug, string]>) {
		const value = read(field);
		if (value !== undefined) flags[slug] = value;
	}
	return flags;
}

export interface LoadSeoHealthOptions {
	/** Bypass the probe memo (the "Re-check now" button). */
	forceProbes?: boolean;
}

export async function buildSeoHealthInput(options: LoadSeoHealthOptions = {}): Promise<SeoHealthInput> {
	await connectDB();
	const settings = await getStoreSettings().catch(() => null);
	const siteUrl = resolvePublicSiteUrl(settings?.publicSiteUrl);
	const rawIndexNowKey = process.env.INDEXNOW_KEY?.trim();
	const indexNowKey = readIndexNowKey();

	const [seoDocs, products, categories, intentSurfaces, probes] = await Promise.all([
		Setting.find({ key: { $in: [...SEO_KEYS] } })
			.select({ key: 1, value: 1 })
			.lean<Array<{ key: string; value: unknown }>>()
			.catch(() => []),
		loadProductRows().catch((error: unknown) => {
			logger.warn({ error }, "seo-health: product snapshot failed");
			return null;
		}),
		loadCategoryRows().catch((error: unknown) => {
			logger.warn({ error }, "seo-health: category snapshot failed");
			return null;
		}),
		loadIntentSurfaceStats().catch(() => null),
		loadProbes(siteUrl, indexNowKey, options.forceProbes === true),
	]);
	const map = new Map(seoDocs.map((doc) => [doc.key, doc.value]));
	const address = map.get("seo.organization.address");
	const robotsDisallow = map.get("seo.robotsDisallow");

	return {
		checkedAt: new Date().toISOString(),
		siteUrl,
		siteUrlSource: siteUrlSource(settings),
		store: {
			siteName: settings?.siteName ?? "",
			supportPhone: settings?.supportPhone ?? "",
			whatsappNumber: settings?.whatsappNumber ?? "",
			storeAddressLine1: settings?.storeAddressLine1 ?? "",
			storeAddressLine2: settings?.storeAddressLine2 ?? "",
			storeHours: settings?.storeHours ?? "",
			brandLogoLight: settings?.brandLogoLight ?? "",
			brandLogoDark: settings?.brandLogoDark ?? "",
			socialFacebook: settings?.socialFacebook ?? "",
			socialInstagram: settings?.socialInstagram ?? "",
			socialTiktok: settings?.socialTiktok ?? "",
			socialYoutube: settings?.socialYoutube ?? "",
			socialGoogleMaps: settings?.socialGoogleMaps ?? "",
			googleBusinessProfileUrl: settings?.googleBusinessProfileUrl ?? "",
		},
		policies: policyFlags(settings),
		seo: {
			googleSiteVerification: str(map.get("seo.googleSiteVerification")),
			bingSiteVerification: str(map.get("seo.bingSiteVerification")),
			robotsDisallow: Array.isArray(robotsDisallow) ? robotsDisallow.filter((path): path is string => typeof path === "string") : null,
			titleTemplate: str(map.get("seo.titleTemplate")) || "{title} | {storeName}",
			defaultDescription: str(map.get("seo.defaultDescription")) || settings?.siteTagline || "",
			ogImageDefault: parseImage(map.get("seo.ogImageDefault")),
			city: str(objField(address, "city")),
			region: str(objField(address, "region")),
			postalCode: str(objField(address, "postalCode")),
			geo: parseGeo(map.get("seo.organization.geo")),
			businessType: str(map.get("seo.organization.businessType")),
		},
		env: {
			indexNowKey,
			indexNowKeyInvalid: Boolean(rawIndexNowKey) && !indexNowKey,
			merchantFeedTokenSet: Boolean(process.env.MERCHANT_FEED_TOKEN?.trim()),
			revalidateSecretSet: Boolean(process.env.REVALIDATE_SECRET?.trim()),
			cronSecretSet: Boolean(process.env.CRON_SECRET?.trim()),
		},
		probes,
		categories,
		products,
		intentSurfaces,
		// Latest `CronRun` per known job (written by the storefront cron wrapper);
		// null until any run is recorded, so the check falls back to SeoSurface staleness.
		cronHeartbeats: await loadCronHeartbeats(),
	};
}

async function loadCronHeartbeats(): Promise<SeoHealthCronHeartbeat[] | null> {
	try {
		const rows = await CronRun.aggregate<{ _id: string; ok: boolean; at: Date }>([
			{ $match: { job: { $in: [...KNOWN_CRON_JOBS] } } },
			{ $sort: { startedAt: -1 } },
			{ $group: { _id: "$job", ok: { $first: "$ok" }, at: { $first: { $ifNull: ["$finishedAt", "$startedAt"] } } } },
		]);
		if (rows.length === 0) {
			return null;
		}
		const byJob = new Map(rows.map((row) => [row._id, row]));
		return KNOWN_CRON_JOBS.map((job) => {
			const row = byJob.get(job);
			return { job, ok: row?.ok ?? false, lastRunAt: row ? new Date(row.at).toISOString() : null };
		});
	} catch {
		return null;
	}
}

export async function loadSeoHealth(options: LoadSeoHealthOptions = {}): Promise<SeoHealthReport> {
	return evaluateSeoHealth(await buildSeoHealthInput(options));
}
