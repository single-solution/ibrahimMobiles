import Link from "next/link";
import {
	Activity,
	AlertTriangle,
	ArrowRight,
	Boxes,
	CalendarDays,
	CheckCircle2,
	Clock,
	Inbox,
	Receipt,
	ShieldAlert,
	Smartphone,
	Sparkles,
	TrendingUp,
	Truck,
	Wallet,
} from "lucide-react";
import { RevenueTrendCard } from "@/app/_components/dashboard/RevenueTrendCard";
import { KpiCard } from "@/app/_components/dashboard/KpiCard";
import { Sparkline } from "@/app/_components/dashboard/Sparkline";
import { DashboardEmptyRow, HeroStat } from "@/app/_components/dashboard/DashboardPrimitives";
import {
	compactRupees,
	DESKTOP_KPI_GRID,
	DESKTOP_RECENT_ACTIVITY_COUNT,
	DESKTOP_RECENT_INQUIRIES_COUNT,
	DESKTOP_RECENT_ORDERS_COUNT,
	formatDayLabel,
	ORDER_STATUS_LABEL,
	ORDER_STATUS_TONE,
	SPARKLINE_DATA_POINTS,
} from "@/app/_components/dashboard/dashboardHelpers";
import { StatusPill } from "@/components/shared/StatusPill";
import { formatActivityAction } from "@/lib/activityLabels";
import type { PerformanceCompare, PerformanceRange } from "@/lib/dashboard/performancePeriod";
import { LOW_STOCK_VARIANT_THRESHOLD } from "@/lib/server/dashboardStats";
import {
	loadAdminActivityCached,
	loadAdminOrdersCached,
	loadDashboardDailyRevenueCached,
	loadDashboardKpisCached,
	loadDashboardRecentInquiriesCached,
	loadPerformanceSummaryCached,
} from "@/lib/cached";
import { formatTimeAgo, STORE_TIME_ZONE, STORE_LOCALE } from "@store/shared";
import { getInitials } from "@/lib/initials";
import { getStoreSettings, type InquiryStatus } from "@store/db";

/* ─────────────────────────── Desktop data slots ─────────────────────────── */

export async function DesktopPerformancePanel({ range, compare }: { range: PerformanceRange; compare: PerformanceCompare }) {
	const summary = await loadPerformanceSummaryCached(range, compare);
	const sparkValues = summary.dailySeries.map((day) => day.rupees);
	return (
		<div className={DESKTOP_KPI_GRID}>
			<KpiCard
				label={`Orders · ${summary.period.rangeLabel}`}
				value={String(summary.orders)}
				changePercent={summary.ordersChangePercent}
				changeLabel={summary.period.comparisonLabel}
				icon={<Receipt size={15} />}
			/>
			<KpiCard
				tone="accent"
				label={`Sales · ${summary.period.rangeLabel}`}
				value={compactRupees(summary.salesRupees)}
				changePercent={summary.salesChangePercent}
				changeLabel={summary.period.comparisonLabel}
				icon={<TrendingUp size={15} />}
				spark={sparkValues.length > 1 ? <Sparkline values={sparkValues.slice(-SPARKLINE_DATA_POINTS)} /> : undefined}
			/>
			<KpiCard
				label="Average order value"
				value={summary.averageOrderRupees > 0 ? compactRupees(summary.averageOrderRupees) : "—"}
				changePercent={summary.orders > 0 ? summary.averageOrderChangePercent : undefined}
				changeLabel={summary.period.comparisonLabel}
				icon={<Wallet size={15} />}
			/>
			<KpiCard
				label="Days with orders"
				value={String(summary.dailySeries.filter((day) => day.rupees > 0).length)}
				hint={`${summary.dailySeries.length} ${summary.dailySeries.length === 1 ? "day" : "days"} in window`}
				icon={<CalendarDays size={15} />}
			/>
		</div>
	);
}

export async function DesktopAttentionKpis() {
	const kpis = await loadDashboardKpisCached();
	return (
		<div className={DESKTOP_KPI_GRID}>
			<KpiCard tone="warn" label="Pending payments" value={String(kpis.pendingPayments)} icon={<Clock size={15} />} hint="Awaiting confirmation" />
			<KpiCard label="Confirmed payments" value={String(kpis.confirmedPayments)} icon={<CheckCircle2 size={15} />} hint="Ready to dispatch" />
			<KpiCard label="Dispatched" value={String(kpis.dispatched)} icon={<Truck size={15} />} hint="In transit" />
			<KpiCard tone="danger" label="Refunds this month" value={String(kpis.moneyBackClaimsThisMonth)} icon={<ShieldAlert size={15} />} hint="Open this month" />
		</div>
	);
}

export async function DesktopStockKpis() {
	const [kpis, settings] = await Promise.all([loadDashboardKpisCached(), getStoreSettings().catch(() => null)]);
	const lowStockHintCount =
		settings && Number.isFinite(settings.lowStockThreshold) && settings.lowStockThreshold >= 0 ? Math.floor(settings.lowStockThreshold) : LOW_STOCK_VARIANT_THRESHOLD;
	return (
		<div className={DESKTOP_KPI_GRID}>
			<KpiCard label="Units in stock" value={String(kpis.unitsInStock)} icon={<Boxes size={15} />} />
			<KpiCard tone="warn" label="Low stock alerts" value={String(kpis.lowStockVariants)} icon={<AlertTriangle size={15} />} hint={`Variants ≤ ${lowStockHintCount} units`} />
			<KpiCard label="Models listed" value={String(kpis.modelsListed)} icon={<Smartphone size={15} />} hint={`${kpis.unitsSoldThisMonth} sold this month`} />
			<KpiCard label="Open inquiries" value={String(kpis.openInquiries)} changePercent={kpis.changePercents.inquiries} changeLabel="vs last week" icon={<Inbox size={15} />} />
		</div>
	);
}

export async function DesktopRecentInquiries() {
	const recentInquiries = await loadDashboardRecentInquiriesCached();
	const nowReferenceIso = new Date().toISOString();
	const items = recentInquiries.slice(0, DESKTOP_RECENT_INQUIRIES_COUNT);
	return (
		<>
			<div className="flex items-center justify-between gap-2 border-b border-[var(--color-ink-100)] px-4 py-2.5 md:px-5 bg-[var(--color-canvas-deep)]">
				<p className="text-[13px] font-semibold text-[var(--color-ink-900)] md:text-sm">Recent inquiries</p>
				<Link href="/inquiries" className="tap inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--color-accent-700)] hover:text-[var(--color-accent-800)]">
					View all <ArrowRight size={11} />
				</Link>
			</div>
			{items.length === 0 ? (
				<p className="px-4 py-4 text-center text-[12.5px] text-[var(--color-ink-500)] md:px-5">No inquiries yet.</p>
			) : (
				<ul className="reveal-stagger divide-y divide-[var(--color-ink-100)]">
					{items.map((inquiry) => {
						const status = inquiry.status as InquiryStatus;
						return (
							<li key={inquiry.id} className="reveal">
								<Link
									href={`/inquiries?inquiry=${inquiry.id}`}
									title={inquiry.subjectProductName ?? inquiry.lastMessagePreview}
									className="tap flex items-center gap-3 px-4 py-3 md:px-5 hover:bg-[var(--color-canvas-deep)] transition-colors"
								>
									<span className="grid size-6 shrink-0 place-items-center rounded-[var(--radius-sm)] bg-[var(--color-canvas-deep)] text-[10px] font-semibold text-[var(--color-ink-700)]">
										{getInitials(inquiry.customerName)}
									</span>
									<div className="min-w-0 flex-1">
										<div className="flex items-center gap-2">
											<p className="truncate text-[12.5px] font-medium text-[var(--color-ink-900)]">{inquiry.customerName}</p>
											{inquiry.unreadByTeam > 0 && (
												<span className="inline-flex items-center justify-center rounded-full bg-danger-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
													{inquiry.unreadByTeam}
												</span>
											)}
										</div>
									</div>
									<span className="shrink-0 text-[11px] font-medium text-[var(--color-ink-400)]">{formatTimeAgo(inquiry.lastMessageAt, nowReferenceIso)}</span>
								</Link>
							</li>
						);
					})}
				</ul>
			)}
		</>
	);
}

export async function DesktopHero() {
	const kpis = await loadDashboardKpisCached();
	const today = new Date().toLocaleDateString(STORE_LOCALE, {
		timeZone: STORE_TIME_ZONE,
		weekday: "long",
		day: "numeric",
		month: "long",
	});
	return (
		<div className="relative min-h-[7.5rem] overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-accent-200)] bg-gradient-to-br from-[var(--color-accent-50)] via-[var(--color-surface)] to-[var(--color-canvas-deep)] px-6 py-5 shadow-[var(--shadow-sm)] md:px-8 md:py-6">
			<div className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full bg-[var(--color-accent-400)]/25 blur-3xl" />
			<div className="pointer-events-none absolute -bottom-24 right-40 size-56 rounded-full bg-[var(--color-accent-300)]/20 blur-3xl" />
			<div className="relative flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
				<div>
					<p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-accent-700)]">
						<Sparkles size={13} /> Overview
					</p>
					<h1 className="mt-1.5 text-[26px] font-semibold leading-tight tracking-tight text-[var(--color-ink-900)]">Welcome back</h1>
					<p className="mt-1 text-[12.5px] text-[var(--color-ink-500)]">{today}</p>
				</div>
				<div className="flex flex-wrap items-stretch gap-2.5">
					<HeroStat icon={<TrendingUp size={15} />} label="Sales today" value={compactRupees(kpis.salesTodayRupees)} changePercent={kpis.changePercents.salesToday} />
					<HeroStat icon={<Receipt size={15} />} label="Orders today" value={String(kpis.ordersToday)} changePercent={kpis.changePercents.ordersToday} />
					<HeroStat icon={<Clock size={15} />} label="Pending payments" value={String(kpis.pendingPayments)} />
				</div>
			</div>
		</div>
	);
}

export async function DesktopRevenueTrend() {
	const points = await loadDashboardDailyRevenueCached();
	const total = points.reduce((sum, point) => sum + point.rupees, 0);
	const peak = points.reduce((best, point) => (point.rupees > best.rupees ? point : best), { date: "", rupees: 0 });
	const activeDays = points.filter((point) => point.rupees > 0).length;
	return (
		<RevenueTrendCard
			points={points}
			totalLabel={compactRupees(total)}
			peakLabel={peak.rupees > 0 ? compactRupees(peak.rupees) : "—"}
			peakDateLabel={peak.date ? formatDayLabel(peak.date) : "—"}
			activeDays={activeDays}
		/>
	);
}

export async function DesktopRecentOrders() {
	const orders = (await loadAdminOrdersCached()).slice(0, DESKTOP_RECENT_ORDERS_COUNT);
	const nowReferenceIso = new Date().toISOString();
	if (orders.length === 0) {
		return <DashboardEmptyRow text="No orders yet." />;
	}
	return (
		<ul className="reveal-stagger divide-y divide-[var(--color-ink-100)]">
			{orders.map((order) => {
				const tone = ORDER_STATUS_TONE[order.status] ?? "neutral";
				return (
					<li key={order.id} className="reveal">
						<Link
							href={`/orders?order=${order.id}`}
							title={`${order.orderNumber} · ${order.customer.name}`}
							className="tap flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--color-canvas-deep)] md:px-5"
						>
							<span className="grid size-7 shrink-0 place-items-center rounded-[var(--radius-md)] bg-[var(--color-canvas-deep)] text-[var(--color-ink-500)]">
								<Receipt size={13} />
							</span>
							<div className="min-w-0 flex-1">
								<div className="flex items-center gap-2">
									<p className="truncate text-[12.5px] font-semibold text-[var(--color-ink-900)]">{order.orderNumber}</p>
									<StatusPill tone={tone}>{ORDER_STATUS_LABEL[order.status] ?? order.status}</StatusPill>
								</div>
								<p className="mt-0.5 truncate text-[11px] text-[var(--color-ink-500)]">
									{order.customer.name} · {order.itemCount} {order.itemCount === 1 ? "item" : "items"}
								</p>
							</div>
							<div className="shrink-0 text-right">
								<p className="text-[12.5px] font-semibold tabular-nums text-[var(--color-ink-900)]">{compactRupees(order.totalRupees)}</p>
								<p className="text-[10.5px] text-[var(--color-ink-400)]">{formatTimeAgo(order.placedAt, nowReferenceIso)}</p>
							</div>
						</Link>
					</li>
				);
			})}
		</ul>
	);
}

export async function DesktopRecentActivity() {
	const entries = (await loadAdminActivityCached()).slice(0, DESKTOP_RECENT_ACTIVITY_COUNT);
	const nowReferenceIso = new Date().toISOString();
	if (entries.length === 0) {
		return <DashboardEmptyRow text="No activity yet." />;
	}
	return (
		<ul className="reveal-stagger divide-y divide-[var(--color-ink-100)]">
			{entries.map((entry) => (
				<li key={entry.id} className="reveal flex items-start gap-3 px-4 py-2.5 md:px-5">
					<span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-[var(--color-canvas-deep)] text-[var(--color-ink-600)]">
						<Activity size={12} />
					</span>
					<div className="min-w-0 flex-1">
						<p className="truncate text-[12px] leading-snug text-[var(--color-ink-900)]">
							<span className="font-semibold">{entry.actorName}</span>
							<span className="text-[var(--color-ink-500)]"> {formatActivityAction(entry.action).toLowerCase()} </span>
							<span className="font-medium">{entry.resourceLabel}</span>
						</p>
						<p className="text-[10.5px] text-[var(--color-ink-400)]">{formatTimeAgo(entry.createdAt, nowReferenceIso)}</p>
					</div>
				</li>
			))}
		</ul>
	);
}
