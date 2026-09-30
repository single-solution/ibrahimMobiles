"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Compass, Eye, Gauge, MousePointerClick, Sparkles, Users } from "lucide-react";
import type { AnalyticsEventItem, AnalyticsPeriod, AnalyticsSummary, FunnelSummary, SpeedInsightsSummary, WebVitalMetricSummary } from "@/lib/server/analyticsData";
import { classNames, formatStoreNumber } from "@store/shared";
import { AnalyticsKpiCard } from "./AnalyticsKpiCard";
import { VitalItemCard } from "./VitalItemCard";
import { AnalyticsInsightsRow } from "./AnalyticsInsightsRow";
import { AnalyticsTrafficGrid } from "./AnalyticsTrafficGrid";
import { AnalyticsActivityRow } from "./AnalyticsActivityRow";
import { PagesModal, ReferrersModal, SearchesModal } from "./AnalyticsListModals";
import { VitalsDiagnosticsModal } from "./VitalsDiagnosticsModal";
import { SessionJourneyModal } from "./SessionJourneyModal";

interface AnalyticsDashboardClientProps {
	initialSummary: AnalyticsSummary;
	initialSpeed: SpeedInsightsSummary;
	initialFunnel: FunnelSummary;
	period: AnalyticsPeriod;
}

const PERIOD_OPTIONS: Array<{ label: string; value: AnalyticsPeriod }> = [
	{ label: "Today (24h)", value: "24h" },
	{ label: "Last 7 Days", value: "7d" },
	{ label: "Last 30 Days", value: "30d" },
	{ label: "Last 90 Days", value: "90d" },
];

export function AnalyticsDashboardClient({ initialSummary, initialSpeed, initialFunnel, period }: AnalyticsDashboardClientProps) {
	const router = useRouter();

	// Modal States
	const [isPagesModalOpen, setIsPagesModalOpen] = useState(false);
	const [isReferrersModalOpen, setIsReferrersModalOpen] = useState(false);
	const [isCitiesModalOpen, setIsCitiesModalOpen] = useState(false);
	const [isSearchesModalOpen, setIsSearchesModalOpen] = useState(false);
	const [isVitalsModalOpen, setIsVitalsModalOpen] = useState(false);
	const [selectedMetric, setSelectedMetric] = useState<WebVitalMetricSummary | null>(null);
	const [selectedSession, setSelectedSession] = useState<AnalyticsEventItem | null>(null);
	const [pageSearchQuery, setPageSearchQuery] = useState("");

	function handlePeriodChange(newPeriod: AnalyticsPeriod) {
		router.push(`/analytics?period=${newPeriod}`);
	}

	const filteredPages = initialSummary.topPages.filter(
		(p) => p.path.toLowerCase().includes(pageSearchQuery.toLowerCase()) || p.title.toLowerCase().includes(pageSearchQuery.toLowerCase()),
	);

	// Multi-step session journey for selected session
	const sessionEvents = selectedSession ? initialSummary.recentEvents.filter((e) => e.sessionId === selectedSession.sessionId) : [];

	return (
		<div className="flex flex-1 flex-col gap-5 overflow-y-auto p-3 md:p-5">
			{/* ═══════════════════════════════════════════════════
			    HEADER & CONTROLS
			    ═══════════════════════════════════════════════════ */}
			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div>
					<p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--color-accent-700)]">Storefront Telemetry</p>
					<h1 className="mt-0.5 text-[20px] font-semibold leading-tight tracking-tight text-[var(--color-ink-900)]">Analytics & Speed Insights</h1>
					<p className="mt-0.5 text-[12px] text-[var(--color-ink-500)]">Live shopper sessions, conversion funnel, search intent, and real-device Core Web Vitals.</p>
				</div>

				<div className="flex flex-wrap items-center gap-2.5">
					{/* Live Online Badge */}
					<div className="flex items-center gap-1.5 rounded-[var(--radius-full)] border border-positive-200 bg-positive-50/90 px-3 py-1 text-[11.5px] font-semibold text-positive-800 shadow-xs">
						<span className="relative flex size-2">
							<span className="absolute inline-flex size-full animate-ping rounded-full bg-positive-400 opacity-75"></span>
							<span className="relative inline-flex size-2 rounded-full bg-positive-500"></span>
						</span>
						<span>{initialSummary.liveVisitors} Online Now</span>
					</div>

					{/* Period Selector Tabs */}
					<div className="flex rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-0.5 shadow-xs">
						{PERIOD_OPTIONS.map((opt) => (
							<button
								key={opt.value}
								type="button"
								onClick={() => handlePeriodChange(opt.value)}
								className={classNames(
									"rounded-[var(--radius-sm)] px-2.5 py-1 text-[11.5px] font-semibold transition-all",
									period === opt.value ? "bg-[var(--color-accent-100)] text-[var(--color-accent-900)] shadow-xs" : "text-[var(--color-ink-600)] hover:text-[var(--color-ink-900)]",
								)}
							>
								{opt.label}
							</button>
						))}
					</div>
				</div>
			</div>

			{/* ═══════════════════════════════════════════════════
			    ROW 1: TOP KPI CARDS (6-CARD BENTO GRID)
			    ═══════════════════════════════════════════════════ */}
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
				<AnalyticsKpiCard
					label="Total Pageviews"
					value={formatStoreNumber(initialSummary.totalPageViews)}
					changePercent={initialSummary.pageViewsChange}
					icon={<Eye size={15} />}
				/>
				<AnalyticsKpiCard
					label="Unique Visitors"
					value={formatStoreNumber(initialSummary.uniqueVisitors)}
					changePercent={initialSummary.uniqueVisitorsChange}
					icon={<Users size={15} />}
				/>
				<AnalyticsKpiCard label="Active Sessions" value={formatStoreNumber(initialSummary.totalSessions)} subtext="Visits with interaction" icon={<Compass size={15} />} />
				<AnalyticsKpiCard
					label="Avg Session Dwell"
					value={`${Math.floor(initialSummary.avgDurationSeconds / 60)}m ${initialSummary.avgDurationSeconds % 60}s`}
					subtext="Time spent on store"
					icon={<Clock size={15} />}
				/>
				<AnalyticsKpiCard label="Bounce Rate" value={`${initialSummary.bounceRate}%`} subtext="Single-page exits" icon={<MousePointerClick size={15} />} />
				<AnalyticsKpiCard
					label="Store Speed Score"
					value={`${initialSpeed.overallScore}/100`}
					tone="accent"
					subtext={initialSpeed.overallScore >= 85 ? "Fast Experience" : "Optimization Recommended"}
					icon={<Gauge size={15} />}
				/>
			</div>

			{/* ═══════════════════════════════════════════════════
			    ROW 2: SPEED INSIGHTS (CORE WEB VITALS)
			    ═══════════════════════════════════════════════════ */}
			<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
				<div className="flex flex-col gap-2 border-b border-[var(--color-ink-100)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
					<div>
						<div className="flex items-center gap-2">
							<span className="grid size-6 place-items-center rounded-[var(--radius-sm)] bg-[var(--color-accent-100)] text-[var(--color-accent-800)]">
								<Gauge size={14} strokeWidth={2.4} />
							</span>
							<h2 className="text-sm font-semibold text-[var(--color-ink-900)]">Real User Speed Insights (Core Web Vitals)</h2>
						</div>
						<p className="mt-0.5 text-[11.5px] text-[var(--color-ink-500)]">Field measurements captured directly from shoppers&apos; devices using Google&apos;s p75 standard.</p>
					</div>

					<button
						type="button"
						onClick={() => setIsVitalsModalOpen(true)}
						className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-canvas)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--color-ink-700)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink-900)]"
					>
						<Sparkles size={13} className="text-[var(--color-accent-700)]" />
						Inspect Diagnostics & Fixes
					</button>
				</div>

				<div className="grid grid-cols-1 divide-y divide-[var(--color-ink-100)] sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-5">
					<VitalItemCard
						metric="LCP"
						name="Largest Contentful Paint"
						summary={initialSpeed.metrics.LCP}
						onInspect={() => {
							setSelectedMetric(initialSpeed.metrics.LCP);
							setIsVitalsModalOpen(true);
						}}
					/>
					<VitalItemCard
						metric="CLS"
						name="Cumulative Layout Shift"
						summary={initialSpeed.metrics.CLS}
						onInspect={() => {
							setSelectedMetric(initialSpeed.metrics.CLS);
							setIsVitalsModalOpen(true);
						}}
					/>
					<VitalItemCard
						metric="INP"
						name="Interaction to Next Paint"
						summary={initialSpeed.metrics.INP}
						onInspect={() => {
							setSelectedMetric(initialSpeed.metrics.INP);
							setIsVitalsModalOpen(true);
						}}
					/>
					<VitalItemCard
						metric="TTFB"
						name="Time to First Byte"
						summary={initialSpeed.metrics.TTFB}
						onInspect={() => {
							setSelectedMetric(initialSpeed.metrics.TTFB);
							setIsVitalsModalOpen(true);
						}}
					/>
					<VitalItemCard
						metric="FCP"
						name="First Contentful Paint"
						summary={initialSpeed.metrics.FCP}
						onInspect={() => {
							setSelectedMetric(initialSpeed.metrics.FCP);
							setIsVitalsModalOpen(true);
						}}
					/>
				</div>
			</div>

			{/* ═══════════════════════════════════════════════════
			    ROW 3: SEARCH INTENT & PRODUCT MERCHANDISING
			    ═══════════════════════════════════════════════════ */}
			<AnalyticsInsightsRow initialSummary={initialSummary} onOpenSearches={() => setIsSearchesModalOpen(true)} />

			{/* ═══════════════════════════════════════════════════
			    ROW 4: 12-COLUMN MAIN BENTO GRID (PAGES, CHANNELS, CITIES)
			    ═══════════════════════════════════════════════════ */}
			<AnalyticsTrafficGrid
				initialSummary={initialSummary}
				initialFunnel={initialFunnel}
				onOpenPages={() => setIsPagesModalOpen(true)}
				onOpenReferrers={() => setIsReferrersModalOpen(true)}
			/>

			{/* ═══════════════════════════════════════════════════
			    ROW 5: REAL-TIME ACTIVITY STREAM & 404 BROKEN LINKS
			    ═══════════════════════════════════════════════════ */}
			<AnalyticsActivityRow initialSummary={initialSummary} onSelectSession={(evt) => setSelectedSession(evt)} />

			{/* ═══════════════════════════════════════════════════
			    MODAL 1: FULL PAGES CATALOG MODAL
			    ═══════════════════════════════════════════════════ */}
			<PagesModal
				isPagesModalOpen={isPagesModalOpen}
				setIsPagesModalOpen={setIsPagesModalOpen}
				pageSearchQuery={pageSearchQuery}
				setPageSearchQuery={setPageSearchQuery}
				filteredPages={filteredPages}
			/>

			{/* ═══════════════════════════════════════════════════
			    MODAL 2: SEARCH QUERIES DEEP DIVE MODAL
			    ═══════════════════════════════════════════════════ */}
			<SearchesModal initialSummary={initialSummary} isSearchesModalOpen={isSearchesModalOpen} setIsSearchesModalOpen={setIsSearchesModalOpen} />

			{/* ═══════════════════════════════════════════════════
			    MODAL 3: FULL REFERRERS & CHANNELS MODAL
			    ═══════════════════════════════════════════════════ */}
			<ReferrersModal initialSummary={initialSummary} isReferrersModalOpen={isReferrersModalOpen} setIsReferrersModalOpen={setIsReferrersModalOpen} />

			{/* ═══════════════════════════════════════════════════
			    MODAL 4: CORE WEB VITALS DIAGNOSTICS MODAL
			    ═══════════════════════════════════════════════════ */}
			<VitalsDiagnosticsModal initialSpeed={initialSpeed} isVitalsModalOpen={isVitalsModalOpen} setIsVitalsModalOpen={setIsVitalsModalOpen} setSelectedMetric={setSelectedMetric} />

			{/* ═══════════════════════════════════════════════════
			    MODAL 5: CUSTOMER JOURNEY & SESSION TIMELINE INSPECTOR
			    ═══════════════════════════════════════════════════ */}
			<SessionJourneyModal selectedSession={selectedSession} setSelectedSession={setSelectedSession} sessionEvents={sessionEvents} />
		</div>
	);
}
