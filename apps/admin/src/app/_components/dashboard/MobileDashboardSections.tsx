import Link from "next/link";
import { CalendarDays, CheckCircle2, Clock, Heart, Receipt, TrendingUp, Users, Wallet } from "lucide-react";
import { MobileStat } from "@/app/_components/dashboard/DashboardPrimitives";
import { compactRupees, INQUIRY_LABEL, INQUIRY_TONE, MOBILE_RECENT_INQUIRIES_COUNT } from "@/app/_components/dashboard/dashboardHelpers";
import { StatusPill } from "@/components/shared/StatusPill";
import { loadDashboardKpisCached, loadDashboardRecentInquiriesCached } from "@/lib/cached";
import { formatTimeAgo } from "@store/shared";
import { getInitials } from "@/lib/initials";
import type { InquiryStatus } from "@store/db";

/* ─────────────────────────── Mobile data slots ─────────────────────────── */

export async function MobileTodayKpis() {
	const kpis = await loadDashboardKpisCached();
	return (
		<div className="reveal-stagger grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-ink-100)] shadow-[var(--shadow-sm)]">
			<MobileStat label="Orders" value={String(kpis.ordersToday)} icon={<Receipt size={14} />} changePercent={kpis.changePercents.ordersToday} />
			<MobileStat label="Sales" value={compactRupees(kpis.salesTodayRupees)} icon={<TrendingUp size={14} />} changePercent={kpis.changePercents.salesToday} />
			<MobileStat label="Pending" value={String(kpis.pendingPayments)} icon={<Clock size={14} />} />
			<MobileStat label="Confirmed" value={String(kpis.confirmedPayments)} icon={<CheckCircle2 size={14} />} />
		</div>
	);
}

export async function MobileMonthKpis() {
	const kpis = await loadDashboardKpisCached();
	return (
		<div className="reveal-stagger grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-ink-100)] shadow-[var(--shadow-sm)]">
			<MobileStat label="Orders" value={String(kpis.ordersThisMonth)} icon={<CalendarDays size={14} />} changePercent={kpis.changePercents.ordersMonth} />
			<MobileStat label="Revenue" value={compactRupees(kpis.salesThisMonthRupees)} icon={<Wallet size={14} />} changePercent={kpis.changePercents.salesMonth} />
			<MobileStat label="Customers" value={String(kpis.totalCustomers)} icon={<Users size={14} />} changePercent={kpis.changePercents.customers} />
			<MobileStat label="Loyalty" value={String(kpis.loyaltyMembers)} icon={<Heart size={14} />} changePercent={kpis.changePercents.loyalty} />
		</div>
	);
}

export async function MobileRecentInquiries() {
	const recentInquiries = await loadDashboardRecentInquiriesCached();
	const nowReferenceIso = new Date().toISOString();
	return (
		<ul className="app-list">
			{recentInquiries.length === 0 ? (
				<li className="app-list-row text-[12px] text-[var(--color-ink-500)]">No inquiries yet.</li>
			) : (
				recentInquiries.slice(0, MOBILE_RECENT_INQUIRIES_COUNT).map((inquiry) => {
					const status = inquiry.status as InquiryStatus;
					return (
						<li key={inquiry.id}>
							<Link href={`/inquiries?inquiry=${inquiry.id}`} title={inquiry.subjectProductName ?? inquiry.lastMessagePreview} className="app-list-row tap flex">
								<span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--color-canvas-deep)] text-[11px] font-semibold text-[var(--color-ink-700)]">
									{getInitials(inquiry.customerName)}
								</span>
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-1.5">
										<p className="truncate text-[13px] font-semibold text-[var(--color-ink-900)]">{inquiry.customerName}</p>
										<StatusPill tone={INQUIRY_TONE[status] ?? "neutral"}>{INQUIRY_LABEL[status] ?? inquiry.status}</StatusPill>
									</div>
								</div>
								<div className="text-right">
									{inquiry.unreadByTeam > 0 ? (
										<StatusPill tone="danger">{inquiry.unreadByTeam}</StatusPill>
									) : (
										<span className="text-[10.5px] font-medium text-[var(--color-ink-400)]">{formatTimeAgo(inquiry.lastMessageAt, nowReferenceIso)}</span>
									)}
								</div>
							</Link>
						</li>
					);
				})
			)}
		</ul>
	);
}
