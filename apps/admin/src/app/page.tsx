import { Suspense } from "react";
import { DashboardAccessBanner } from "@/app/_components/dashboard/DashboardAccessBanner";
import { MobileHubSections } from "@/app/_components/dashboard/MobileHubSections";
import { DashboardMobileEyebrowActions, DashboardSectionActionLink } from "@/app/_components/dashboard/DashboardQuickLinks";
import { PerformancePeriodSelector } from "@/app/_components/dashboard/PerformancePeriodSelector";
import { SectionHeader } from "@/app/_components/dashboard/DashboardPrimitives";
import { ShopHealthSection } from "@/app/_components/dashboard/ShopHealthSection";
import { SeoHealthSection } from "@/app/_components/dashboard/SeoHealthSection";
import { MobileMonthKpis, MobileRecentInquiries, MobileTodayKpis } from "@/app/_components/dashboard/MobileDashboardSections";
import {
	DesktopAttentionKpis,
	DesktopHero,
	DesktopPerformancePanel,
	DesktopRecentActivity,
	DesktopRecentInquiries,
	DesktopRecentOrders,
	DesktopRevenueTrend,
	DesktopStockKpis,
} from "@/app/_components/dashboard/DesktopDashboardSections";
import {
	DesktopHeroFallback,
	DesktopKpiGridFallback,
	DesktopPerformanceFallback,
	DesktopRecentInquiriesFallback,
	DesktopRecentRowsFallback,
	MobileHubFallback,
	MobileInquiriesFallback,
	MobileKpiGridFallback,
	PeriodSelectorFallback,
	RevenueTrendFallback,
	ShopHealthFallback,
} from "@/app/_components/dashboard/DashboardSkeletons";
import { DESKTOP_RECENT_ACTIVITY_COUNT, DESKTOP_RECENT_ORDERS_COUNT } from "@/app/_components/dashboard/dashboardHelpers";
import { adminDefaultPageClass } from "@/components/shared/workspaceUi";
import { hasPermission } from "@/lib/permissions";
import { requirePageSession } from "@/lib/server/requirePageSession";
import { isPerformanceCompare, isPerformanceRange, type PerformanceCompare, type PerformanceRange } from "@/lib/dashboard/performancePeriod";

export const dynamic = "force-dynamic";

interface AdminOverviewSearchParams {
	range?: string;
	compare?: string;
}

/**
 * Admin overview / dashboard.
 *
 * Render strategy — static-first, independently-streaming sections:
 *   1. `requirePageSession()` is the only top-level await — fast auth
 *      check that gates the entire page (without a session there's
 *      nothing to show).
 *   2. The shell + every static section header (eyebrows, titles,
 *      subtitles, "View all" links) renders synchronously, so on
 *      navigation the user sees the layout, headings, and quick links
 *      immediately.
 *   3. Each data block sits behind its own `<Suspense>` boundary and
 *      awaits ONLY the slice it needs:
 *        • KPI grids       → `loadDashboardKpisCached` (~15 aggregations)
 *        • Sparkline data  → `loadDashboardDailyRevenueCached` (1 agg)
 *        • Recent inquiries→ `loadDashboardRecentInquiriesCached` (1 find)
 *      No bundled "wait for everything" fetch — the recent-inquiries
 *      list lights up the instant its lightweight find returns, the
 *      sparklines light up when the daily-revenue aggregation lands,
 *      and the KPI grids light up when their share is ready. Each
 *      skeleton clears the moment its own data arrives.
 *
 * Net effect: the page paints in <50ms, content streams in piece by piece.
 */
export default async function AdminOverviewPage({
	searchParams,
}: {
	// Next 16 hands these in async — preserve that signature so we don't
	// regress on the streaming render.
	searchParams?: Promise<AdminOverviewSearchParams>;
}) {
	const actor = await requirePageSession("/");
	const canViewOrders = hasPermission(actor, "order_view");
	const canViewActivity = hasPermission(actor, "activity_view");
	const canViewSeoHealth = hasPermission(actor, "settings_view");
	const resolved = (await searchParams) ?? {};
	const range: PerformanceRange = isPerformanceRange(resolved.range) ? resolved.range : "month";
	const compare: PerformanceCompare = isPerformanceCompare(resolved.compare) ? resolved.compare : "previous";

	return (
		<div className={adminDefaultPageClass}>
			<Suspense fallback={null}>
				<DashboardAccessBanner />
			</Suspense>
			{/* Mobile only — compact native layout */}
			<div className="reveal-stagger md:hidden">
				<div className="reveal">
					<p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--color-accent-700)]">Overview</p>
					<h1 className="mt-1 text-[20px] font-semibold leading-tight tracking-tight text-[var(--color-ink-900)]">Welcome back</h1>
				</div>

				<Suspense fallback={<MobileHubFallback />}>
					<MobileHubSections />
				</Suspense>

				<div className="reveal app-section">
					<div className="app-section-eyebrow">
						<span>Today</span>
						<DashboardMobileEyebrowActions variant="today" />
					</div>
					<Suspense fallback={<MobileKpiGridFallback />}>
						<MobileTodayKpis />
					</Suspense>
				</div>

				<div className="reveal app-section">
					<div className="app-section-eyebrow">
						<span>This month</span>
						<DashboardMobileEyebrowActions variant="month" />
					</div>
					<Suspense fallback={<MobileKpiGridFallback />}>
						<MobileMonthKpis />
					</Suspense>
				</div>

				<div className="reveal app-section">
					<div className="app-section-eyebrow">
						<span>Shop health</span>
					</div>
					<Suspense fallback={<ShopHealthFallback />}>
						<ShopHealthSection />
					</Suspense>
				</div>

				{canViewSeoHealth && (
					<div className="reveal app-section">
						<div className="app-section-eyebrow">
							<span>SEO health</span>
						</div>
						<Suspense fallback={<ShopHealthFallback />}>
							<SeoHealthSection />
						</Suspense>
					</div>
				)}

				<div className="reveal app-section">
					<div className="app-section-eyebrow">
						<span>Recent inquiries</span>
						<DashboardMobileEyebrowActions variant="inquiries" />
					</div>
					<Suspense fallback={<MobileInquiriesFallback />}>
						<MobileRecentInquiries />
					</Suspense>
				</div>
			</div>

			{/* Desktop layout — Bento-style grid to maximize horizontal space.
          Uses a 12-column grid on xl screens (8 for main metrics, 4 for insights). */}
			<div className="reveal-stagger hidden md:block">
				<div className="mx-auto max-w-[1600px]">
					<section className="reveal mb-6">
						<Suspense fallback={<DesktopHeroFallback />}>
							<DesktopHero />
						</Suspense>
					</section>

					<div className="grid items-start gap-6 xl:grid-cols-12">
						{/* Main Metric Column */}
						<div className="min-w-0 flex-1 space-y-6 xl:col-span-8">
							<section className="reveal">
								<SectionHeader
									title="Performance"
									subtitle="Pick a window — every tile re-runs against your chosen range and comparison."
									action={
										<Suspense fallback={<PeriodSelectorFallback />}>
											<PerformancePeriodSelector range={range} compare={compare} />
										</Suspense>
									}
								/>
								<Suspense key={`${range}-${compare}`} fallback={<DesktopPerformanceFallback />}>
									<DesktopPerformancePanel range={range} compare={compare} />
								</Suspense>
								<div className="mt-4">
									<Suspense fallback={<RevenueTrendFallback />}>
										<DesktopRevenueTrend />
									</Suspense>
								</div>
							</section>

							<section className="reveal">
								<SectionHeader
									title="What needs your attention"
									subtitle="Pending payments first, then dispatch and delivery."
									action={<DashboardSectionActionLink href="/inquiries" label="Open inquiries" permission="inquiry_view" />}
								/>
								<Suspense fallback={<DesktopKpiGridFallback />}>
									<DesktopAttentionKpis />
								</Suspense>
							</section>

							<section className="reveal">
								<SectionHeader
									title="What's in stock and what's hot"
									subtitle="Stock, low-stock alerts, listings, and inquiry inbox."
									action={<DashboardSectionActionLink href="/products" label="Manage products" permission="product_view" />}
								/>
								<Suspense fallback={<DesktopKpiGridFallback />}>
									<DesktopStockKpis />
								</Suspense>
							</section>
						</div>

						{/* Insights & Health Column */}
						<div className="min-w-0 flex-1 space-y-6 xl:col-span-4">
							<section className="reveal">
								<SectionHeader title="Quick insights & health" subtitle="Configuration, catalog hygiene, and recent inquiries." />
								<div className="flex flex-col gap-4">
									<Suspense fallback={<ShopHealthFallback />}>
										<ShopHealthSection />
									</Suspense>
									{canViewSeoHealth && (
										<Suspense fallback={<ShopHealthFallback />}>
											<SeoHealthSection />
										</Suspense>
									)}
									<div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
										<Suspense fallback={<DesktopRecentInquiriesFallback />}>
											<DesktopRecentInquiries />
										</Suspense>
									</div>
								</div>
							</section>

							{canViewOrders && (
								<section className="reveal">
									<SectionHeader
										title="Latest orders"
										subtitle="The most recent orders placed across the store."
										action={<DashboardSectionActionLink href="/orders" label="All orders" permission="order_view" />}
									/>
									<div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
										<Suspense fallback={<DesktopRecentRowsFallback rows={DESKTOP_RECENT_ORDERS_COUNT} />}>
											<DesktopRecentOrders />
										</Suspense>
									</div>
								</section>
							)}

							{canViewActivity && (
								<section className="reveal">
									<SectionHeader
										title="Latest activity"
										subtitle="Who changed what across the admin, most recent first."
										action={<DashboardSectionActionLink href="/activity" label="Activity log" permission="activity_view" />}
									/>
									<div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
										<Suspense fallback={<DesktopRecentRowsFallback rows={DESKTOP_RECENT_ACTIVITY_COUNT} />}>
											<DesktopRecentActivity />
										</Suspense>
									</div>
								</section>
							)}
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}
