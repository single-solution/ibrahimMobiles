"use client";

import { Copy } from "lucide-react";
import { Button } from "@store/ui";
import { formatPrice, formatTimeAgo, STORE_TIME_ZONE, STORE_LOCALE } from "@store/shared";
import type { AdminCustomer, AdminInquirySummary, AdminLoyaltyAccount, AdminOrderSummary } from "@/types/models";
import { CustomerInquiriesTab } from "./CustomerInquiriesTab";
import { CustomerOrdersTab } from "./CustomerOrdersTab";
import { CustomerStatCard, type CustomerDetailTab } from "./customerDetailUi";

export function CustomerOverviewTab({
	customer,
	loyaltyAccount,
	programmeRupeesPerPoint,
	orders,
	inquiries,
	deleteBlocked,
	onCopyId,
	onGoTab,
}: {
	customer: AdminCustomer;
	loyaltyAccount: AdminLoyaltyAccount | null;
	programmeRupeesPerPoint: number;
	orders: AdminOrderSummary[];
	inquiries: AdminInquirySummary[];
	deleteBlocked: boolean;
	onCopyId: () => void;
	onGoTab: (tab: CustomerDetailTab) => void;
}) {
	return (
		<div className="space-y-5">
			<div className="grid gap-3 sm:grid-cols-3">
				<CustomerStatCard label="Lifetime spend" value={formatPrice(customer.lifetimeSpendRupees)} />
				<CustomerStatCard label="Orders" value={String(customer.orderCount)} />
				<CustomerStatCard
					label="Loyalty balance"
					value={loyaltyAccount ? `${loyaltyAccount.balance.toLocaleString()} pts` : "—"}
					sub={loyaltyAccount ? formatPrice(loyaltyAccount.balance * programmeRupeesPerPoint) : undefined}
				/>
			</div>

			<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
				<p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Account & support</p>
				<ul className="mt-3 space-y-2 text-xs text-[var(--color-ink-700)]">
					<li className="flex flex-wrap items-center gap-2">
						<span className="text-[var(--color-ink-500)]">Customer ID</span>
						<code className="rounded bg-[var(--color-canvas-deep)] px-1.5 py-0.5 font-mono text-[10px]">{customer.id}</code>
						<Button variant="ghost" size="sm" leadingIcon={<Copy size={11} />} onClick={onCopyId}>
							Copy
						</Button>
					</li>
					<li>
						<span className="text-[var(--color-ink-500)]">Customer login</span>
						<span className="ml-2">OTP via {customer.phoneNumber}</span>
					</li>
					<li>
						<span className="text-[var(--color-ink-500)]">Member since</span>
						<span className="ml-2">{new Date(customer.createdAt).toLocaleString(STORE_LOCALE, { timeZone: STORE_TIME_ZONE })}</span>
					</li>
					<li>
						<span className="text-[var(--color-ink-500)]">Last updated</span>
						<span className="ml-2">{formatTimeAgo(customer.updatedAt)}</span>
					</li>
					{deleteBlocked ? (
						<li className="rounded-[var(--radius-md)] border border-caution-100 bg-caution-50 px-2.5 py-2 text-caution-900">
							This customer has {customer.orderCount} order
							{customer.orderCount === 1 ? "" : "s"} — delete is blocked to preserve order history.
						</li>
					) : null}
				</ul>
			</section>

			{customer.notes ? (
				<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
					<p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Internal notes</p>
					<p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[var(--color-ink-700)]">{customer.notes}</p>
				</section>
			) : null}

			{orders.length > 0 ? (
				<section>
					<div className="mb-2 flex items-center justify-between">
						<p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Recent orders</p>
						<Button variant="ghost" size="sm" onClick={() => onGoTab("orders")}>
							View all
						</Button>
					</div>
					<CustomerOrdersTab orders={orders.slice(0, 3)} compact />
				</section>
			) : null}

			{inquiries.length > 0 ? (
				<section>
					<div className="mb-2 flex items-center justify-between">
						<p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Recent inquiries</p>
						<Button variant="ghost" size="sm" onClick={() => onGoTab("inquiries")}>
							View all
						</Button>
					</div>
					<CustomerInquiriesTab inquiries={inquiries.slice(0, 3)} phoneNumber={customer.phoneNumber} compact />
				</section>
			) : null}
		</div>
	);
}
