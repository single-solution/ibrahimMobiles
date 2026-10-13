/**
 * Admin-app read caching.
 *
 * Admin pages are far less hot than the storefront (one operator per
 * tenant vs many concurrent visitors), but the dashboard alone fires
 * ~18 parallel Mongo round-trips, and list pages re-fetch the whole
 * catalog on every navigation. A short 30s cross-request cache makes
 * navigation between admin pages feel instant without compromising
 * freshness — every mutation route handler calls
 * `revalidateTag(ADMIN_CACHE_TAG)` to bust the layer immediately.
 *
 * Two tiers, identical to the storefront pattern:
 *
 *   1. React `cache()` — per-render dedupe. Used by lookups that
 *      `generateMetadata` and the page body both call (no metadata
 *      generators in admin today, but we set up the shape so future
 *      pages benefit automatically).
 *
 *   2. Next.js `unstable_cache` — cross-request dedupe. Used for the
 *      dashboard aggregation bundle and the catalog list reads.
 */
import { unstable_cache } from "next/cache";

import { ActivityEntry, connectDB, Customer, getStoreSettings, Inquiry, Offer, Order, SIGNED_IN_INQUIRY_FILTER, User } from "@store/db";
import {
	escapeRegex,
	isLocalPublicSiteUrlFallback,
	isRevenueStatus,
	ORDER_NET_REVENUE_EXPR,
	logger,
	LOYALTY_POINT_TO_RUPEE,
	MAX_INPUT_LENGTH,
	resolvePublicSiteUrl,
} from "@store/shared";

import {
	loadDashboardDailyRevenue as loadDashboardDailyRevenueRaw,
	loadDashboardKpis as loadDashboardKpisRaw,
	loadDashboardRecentInquiries as loadDashboardRecentInquiriesRaw,
	loadPerformanceSummary as loadPerformanceSummaryRaw,
} from "@/lib/server/dashboardStats";
import type { PerformanceCompare, PerformanceRange } from "@/lib/dashboard/performancePeriod";
import { loadShopHealth as loadShopHealthRaw } from "@/lib/server/shopHealth";
import { loadSeoHealth as loadSeoHealthRaw, SEO_HEALTH_CACHE_TAG, SEO_HEALTH_CACHE_TTL_SECONDS } from "@/lib/server/seoHealth";
import { loadProductWizardCatalog as loadProductWizardCatalogRaw, type ProductWizardCatalog } from "@/lib/products/loadProductWizardCatalog";
import { toActivityResponse, type ActivityEntryLean } from "@/lib/serializers/activity";
import { summariseInquiry, type InquiryLean } from "@/lib/serializers/inquiry";
import { toOfferResponse, type OfferLean } from "@/lib/serializers/offer";
import { summariseOrder, type OrderLean } from "@/lib/serializers/order";
import { buildOrderListFilter, parseOrderListParams } from "@/lib/orders/orderListFilter";
import { loadCustomerListCounts, loadCustomerListPage, type CustomerListParams } from "@/lib/server/customerListQuery";
import { loadProductCategoryCounts, loadProductListPage, type ProductListPage, type ProductListParams } from "@/lib/server/productListQuery";
import type { ListResponse } from "@/lib/api/listOptions";
import { toUserResponse, type UserLean } from "@/lib/serializers/user";
import type { AdminActivityEntry, AdminCustomerSummary, AdminInquirySummary, AdminOffer, AdminOrderSummary, AdminUser } from "@/types/models";

/** Tag for admin reads. Any admin mutation that should reflect
 *  immediately should call `revalidateTag(ADMIN_CACHE_TAG)`. */
export const ADMIN_CACHE_TAG = "admin";

/** Seconds the cross-request layer holds onto admin reads. Chosen so
 *  the dashboard feels live (numbers age at most by ~half-minute)
 *  while still saving Mongo round-trips on a busy admin session. */
const ADMIN_CACHE_TTL_SECONDS = 30;

/**
 * Three independent cached loaders behind the dashboard.
 *
 * Split loaders so each dashboard section can suspend on only the aggregations it needs.
 * Any admin mutation that should reflect immediately calls `bustAdminCaches()`.
 */

export const loadDashboardKpisCached = unstable_cache(() => loadDashboardKpisRaw(), ["admin-dashboard-kpis"], { revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] });

export const loadDashboardDailyRevenueCached = unstable_cache(() => loadDashboardDailyRevenueRaw(), ["admin-dashboard-daily-revenue"], {
	revalidate: ADMIN_CACHE_TTL_SECONDS,
	tags: [ADMIN_CACHE_TAG],
});

export const loadDashboardRecentInquiriesCached = unstable_cache(() => loadDashboardRecentInquiriesRaw(), ["admin-dashboard-recent-inquiries"], {
	revalidate: ADMIN_CACHE_TTL_SECONDS,
	tags: [ADMIN_CACHE_TAG],
});

/**
 * Period-aware performance summary cache. The cache key includes the
 * range + compare arguments so each (range, compare) tuple gets its
 * own slot. Same 15s TTL as the rest of the dashboard.
 */
export const loadPerformanceSummaryCached = unstable_cache(
	async (range: PerformanceRange, compare: PerformanceCompare) => loadPerformanceSummaryRaw({ range, compare }),
	["admin-dashboard-performance-summary"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

/** Shop health card — settings + catalog hygiene + stock readiness. */
export const loadShopHealthCached = unstable_cache(() => loadShopHealthRaw(), ["admin-dashboard-shop-health"], { revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] });

/** SEO health report (dashboard card + /settings/seo-health). Storefront
 *  probes inside are memoised for the same 10 min, so neither dashboard
 *  renders nor admin mutations (which bust `admin`) re-probe more often. */
export const loadSeoHealthCached = unstable_cache(() => loadSeoHealthRaw(), ["admin-seo-health"], {
	revalidate: SEO_HEALTH_CACHE_TTL_SECONDS,
	tags: [ADMIN_CACHE_TAG, SEO_HEALTH_CACHE_TAG],
});

import { revalidateTag } from "next/cache";
import { after } from "next/server";

/** Tag for filter-independent storefront reads — duplicated from
 *  `apps/web/src/lib/core/cached.ts` so we can flush it from an
 *  admin mutation without cross-app importing. */
const STOREFRONT_CACHE_TAG = "storefront";

/**
 * Granular storefront tags (mirrors `CACHE_TAGS` in
 * `apps/web/src/lib/core/cached.ts`). Every storefront loader also carries
 * `storefront`, so pass `STOREFRONT_TAGS.all` only when a change affects
 * everything.
 */
export const STOREFRONT_TAGS = {
	all: STOREFRONT_CACHE_TAG,
	catalog: "catalog",
	offers: "offers",
	settings: "settings",
} as const;

/**
 * Profile passed to `revalidateTag` in Next 16. Per Next.js docs, route
 * handlers (where we live) cannot use `updateTag` — they must call
 * `revalidateTag(tag, profile)` and `"max"` means "expire immediately
 * and revalidate on the next read", which is what we want after a
 * mutation.
 *
 * See: https://nextjs.org/docs/messages/revalidate-tag-single-arg
 */
const REVALIDATE_PROFILE = "max";

/** Upper bound on the storefront revalidate webhook — it runs in `after()`,
 *  so it never delays the admin response, but it must not hang the function. */
const STOREFRONT_REVALIDATE_TIMEOUT_MS = 3_000;

/**
 * The admin app is a separate deployment, so a local `revalidateTag`
 * only flushes *this* deployment's data cache. The storefront exposes
 * `POST /api/revalidate` (Bearer `REVALIDATE_SECRET`, body `{ tags }`) so
 * admin mutations can flush its cache too.
 */
async function postStorefrontRevalidate(tags: readonly string[]): Promise<void> {
	const secret = process.env.REVALIDATE_SECRET?.trim();
	if (!secret) {
		logger.warn({ tags }, "storefront-revalidate: REVALIDATE_SECRET not set; storefront cache left to TTL");
		return;
	}
	const settings = await getStoreSettings().catch(() => null);
	const baseUrl = resolvePublicSiteUrl(settings?.publicSiteUrl);
	// A loopback storefront under `next start` means "not configured" — except in
	// the Playwright E2E stack (explicit E2E_TEST_MODE, never on Vercel production),
	// where both apps really run on localhost. The target stays loopback either way.
	const isE2eLoopbackStack = process.env.E2E_TEST_MODE === "1" && process.env.VERCEL_ENV !== "production";
	if (process.env.NODE_ENV === "production" && isLocalPublicSiteUrlFallback(baseUrl) && !isE2eLoopbackStack) {
		logger.warn({ tags }, "storefront-revalidate: storefront URL not configured; skipping");
		return;
	}
	const response = await fetch(`${baseUrl}/api/revalidate`, {
		method: "POST",
		headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
		body: JSON.stringify({ tags }),
		cache: "no-store",
		signal: AbortSignal.timeout(STOREFRONT_REVALIDATE_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Storefront revalidate responded ${response.status}`);
	}
}

/**
 * Flush the admin read cache only. Use for mutations whose data never
 * reaches the storefront cache (orders, inquiries, customers, team,
 * loyalty, activity, read receipts).
 */
export function bustAdminOnlyCaches(): void {
	revalidateTag(ADMIN_CACHE_TAG, REVALIDATE_PROFILE);
}

/**
 * Flush the admin cache (dashboard, stats) and the storefront cache
 * (brand list, category list, product page, settings) in one call.
 *
 * Call this from mutations that change a row a shopper can see —
 * products/brands/categories/grades/attributes/offers/storefront
 * settings. The storefront tags are revalidated locally (same-project
 * deploys, dev) and on the storefront deployment via its revalidate
 * webhook, fired from `after()` so the admin response isn't delayed.
 */
export function bustAdminCaches(tags: readonly string[] = [STOREFRONT_CACHE_TAG]): void {
	revalidateTag(ADMIN_CACHE_TAG, REVALIDATE_PROFILE);
	for (const tag of tags) {
		revalidateTag(tag, REVALIDATE_PROFILE);
	}
	if (tags.length === 0) {
		return;
	}
	const tagList = [...tags];
	after(() =>
		postStorefrontRevalidate(tagList).catch((error: unknown) => {
			logger.warn({ error, tags: tagList }, "storefront-revalidate: request failed; storefront cache left to TTL");
		}),
	);
}

// ────────────────────────────────────────────────────────────────
// Admin list page loaders (cached)
//
// Every list page (products / orders / customers / inquiries / team /
// offers / activity) used to re-run its Mongo find on every visit —
// even a sidebar click already showing the data in the router cache.
// Wrapping the find + serializer in `unstable_cache` makes repeat
// admin navigation effectively free for 15s, and the existing
// `bustAdminCaches()` calls in mutation routes flush these tags
// alongside the dashboard ones.
// ────────────────────────────────────────────────────────────────

const ADMIN_ORDERS_LIST_LIMIT = 200;
const ADMIN_OFFERS_LIST_LIMIT = 200;
const ADMIN_ACTIVITY_LIST_LIMIT = 200;

/** First-page size for the scroll-to-load-more admin workspaces (orders,
 *  customers, inquiries). Subsequent pages come from the list endpoints. */
const ADMIN_LIST_PAGE_SIZE = 24;

/** Wizard catalog (categories, brands, grades, attributes) for the products workspace. */
export const loadAdminProductCatalogCached = unstable_cache((): Promise<ProductWizardCatalog> => loadProductWizardCatalogRaw(), ["admin-products-catalog"], {
	revalidate: ADMIN_CACHE_TTL_SECONDS,
	tags: [ADMIN_CACHE_TAG],
});

/** Non-archived product count per category (sidebar badges). */
export const loadAdminProductCategoryCounts = unstable_cache(() => loadProductCategoryCounts(), ["admin-products-category-counts"], {
	revalidate: ADMIN_CACHE_TTL_SECONDS,
	tags: [ADMIN_CACHE_TAG],
});

/** SSR first page of the products workspace (filter/search-aware) + facet counts. */
export const loadAdminProductsPage = unstable_cache(
	(params: ProductListParams): Promise<ProductListPage> => loadProductListPage({ ...params, page: 1, limit: ADMIN_LIST_PAGE_SIZE }),
	["admin-products-page"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

export const loadAdminOrdersCached = unstable_cache(
	async (): Promise<AdminOrderSummary[]> => {
		await connectDB();
		const docs = await Order.find().sort({ placedAt: -1 }).limit(ADMIN_ORDERS_LIST_LIMIT).lean<OrderLean[]>();
		return docs.map(summariseOrder);
	},
	["admin-orders-list"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

/** Exposed so callers can format the customers page consistently. */
export const ADMIN_LOYALTY_POINT_TO_RUPEE = LOYALTY_POINT_TO_RUPEE;

// ── Scroll-to-load-more seeds (orders / customers / inquiries) ──────
//
// Each list workspace now server-paginates over its `/api/*` endpoint.
// The page renders the SSR first page (flash-free) via `loadAdmin*Page`
// (filter/search-aware, page size `ADMIN_LIST_PAGE_SIZE`); the sidebar
// counts/stats come from `loadAdmin*Counts`, computed over ALL records
// so they stay exact as the list pages in. `countDocuments` runs only
// for the seed and on a filter/search change — `loadMore` reuses the
// seeded total, so deeper pages never re-count.

export interface AdminOrdersCounts {
	byStatus: Record<string, number>;
	total: number;
	pending: number;
	netRevenueRupees: number;
}

export const loadAdminOrdersCounts = unstable_cache(
	async (): Promise<AdminOrdersCounts> => {
		await connectDB();
		const rows = await Order.aggregate<{ _id: string; count: number; revenue: number }>([
			{ $group: { _id: "$status", count: { $sum: 1 }, revenue: { $sum: ORDER_NET_REVENUE_EXPR } } },
		]);
		const byStatus: Record<string, number> = {};
		let total = 0;
		let netRevenueRupees = 0;
		for (const row of rows) {
			byStatus[row._id] = row.count;
			total += row.count;
			// Net revenue = shared REVENUE_STATUSES (confirmed → delivered), net of refunds.
			if (isRevenueStatus(row._id)) {
				netRevenueRupees += row.revenue;
			}
		}
		return { byStatus, total, pending: byStatus["pending-payment"] ?? 0, netRevenueRupees };
	},
	["admin-orders-counts"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

export const loadAdminOrdersPage = unstable_cache(
	async (params: Record<string, string | undefined>): Promise<ListResponse<AdminOrderSummary>> => {
		await connectDB();
		const filter = buildOrderListFilter(parseOrderListParams(params));
		const [docs, total] = await Promise.all([Order.find(filter).sort({ placedAt: -1 }).limit(ADMIN_LIST_PAGE_SIZE).lean<OrderLean[]>(), Order.countDocuments(filter)]);
		return { items: docs.map(summariseOrder), total, page: 1, limit: ADMIN_LIST_PAGE_SIZE };
	},
	["admin-orders-page"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

export const loadAdminCustomersPage = unstable_cache(
	(params: CustomerListParams): Promise<ListResponse<AdminCustomerSummary>> => loadCustomerListPage({ ...params, limit: ADMIN_LIST_PAGE_SIZE }),
	["admin-customers-page"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

export const loadAdminCustomersCounts = unstable_cache(() => loadCustomerListCounts(), ["admin-customers-counts"], {
	revalidate: ADMIN_CACHE_TTL_SECONDS,
	tags: [ADMIN_CACHE_TAG],
});

export const loadAdminInquiriesPage = unstable_cache(
	async (params: { search?: string }): Promise<ListResponse<AdminInquirySummary>> => {
		await connectDB();
		const search = (params.search ?? "").trim().slice(0, MAX_INPUT_LENGTH);
		let filter: Record<string, unknown> = SIGNED_IN_INQUIRY_FILTER;
		if (search) {
			const pattern = escapeRegex(search);
			filter = {
				$and: [
					SIGNED_IN_INQUIRY_FILTER,
					{
						$or: [
							{ customerName: { $regex: pattern, $options: "i" } },
							{ phoneNumber: { $regex: pattern, $options: "i" } },
							{ subjectProductName: { $regex: pattern, $options: "i" } },
							{ lastMessagePreview: { $regex: pattern, $options: "i" } },
						],
					},
				],
			};
		}
		const [docs, total] = await Promise.all([
			Inquiry.find(filter).select({ messages: 0 }).sort({ lastMessageAt: -1 }).limit(ADMIN_LIST_PAGE_SIZE).lean<InquiryLean[]>(),
			Inquiry.countDocuments(filter),
		]);
		return { items: docs.map(summariseInquiry), total, page: 1, limit: ADMIN_LIST_PAGE_SIZE };
	},
	["admin-inquiries-page"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

export const loadAdminTeamCached = unstable_cache(
	async (): Promise<AdminUser[]> => {
		await connectDB();
		const docs = await User.find().sort({ name: 1 }).lean<UserLean[]>();
		return docs.map(toUserResponse);
	},
	["admin-team-list"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

export const loadAdminOffersCached = unstable_cache(
	async (): Promise<AdminOffer[]> => {
		await connectDB();
		const docs = await Offer.find().sort({ sortOrder: 1, createdAt: -1 }).limit(ADMIN_OFFERS_LIST_LIMIT).lean<OfferLean[]>();
		return docs.map(toOfferResponse);
	},
	["admin-offers-list"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

export const loadAdminActivityCached = unstable_cache(
	async (): Promise<AdminActivityEntry[]> => {
		await connectDB();
		const docs = await ActivityEntry.find().sort({ createdAt: -1 }).limit(ADMIN_ACTIVITY_LIST_LIMIT).lean<ActivityEntryLean[]>();
		return docs.map(toActivityResponse);
	},
	["admin-activity-list"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);

export interface SidebarSummaryCounts {
	ordersUnread: number;
	customersUnread: number;
	inquiriesUnread: number;
}

/**
 * Sidebar badges. Orders / customers count documents newer than the admin's
 * own "seen up to" watermark (`User.lastSeenOrdersAt` / `lastSeenCustomersAt`,
 * advanced when they open the list — `POST /api/sidebar/seen`), served by the
 * `placedAt` / `createdAt` indexes. Watermarks are part of the cache key, so
 * advancing one yields fresh counts immediately. Inquiries keep the shared
 * team-level `unreadByTeam` state.
 */
export const loadSidebarSummaryCached = unstable_cache(
	async (_actorId: string, ordersSinceMs: number, customersSinceMs: number): Promise<SidebarSummaryCounts> => {
		await connectDB();
		const [ordersUnread, customersUnread, inquiriesUnread] = await Promise.all([
			Order.countDocuments({ placedAt: { $gt: new Date(ordersSinceMs) } }),
			Customer.countDocuments({ createdAt: { $gt: new Date(customersSinceMs) } }),
			Inquiry.countDocuments({
				...SIGNED_IN_INQUIRY_FILTER,
				unreadByTeam: { $gt: 0 },
			}),
		]);
		return { ordersUnread, customersUnread, inquiriesUnread };
	},
	["admin-sidebar-summary-v2"],
	{ revalidate: ADMIN_CACHE_TTL_SECONDS, tags: [ADMIN_CACHE_TAG] },
);
