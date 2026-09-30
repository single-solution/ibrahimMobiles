"use client";

import { Receipt } from "lucide-react";
import { classNames, formatPrice, formatStorefrontDate, ORDER_MONEY_METHOD_LABELS } from "@store/shared";
import { Card } from "@/components/ui/Card";

import type { Order } from "@/lib/core/orderSerializer";

/** Payments received and refunds issued on an order (customer view). Renders nothing until money has moved. */
export function OrderPaymentsCard({ order }: { order: Order }) {
	if (order.payments.length === 0 && order.refunds.length === 0) {
		return null;
	}
	const { money } = order;
	return (
		<Card className="overflow-hidden">
			<div className="flex items-center justify-between gap-2 border-b border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/60 px-4 py-3 md:px-5">
				<p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Payments</p>
				{money.refundState === "partial" ? (
					<span className="rounded-full bg-[var(--color-warn-50)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warn-800)]">Partially refunded</span>
				) : money.refundState === "full" ? (
					<span className="rounded-full bg-[var(--color-danger-50)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-danger-800)]">Refunded</span>
				) : null}
			</div>
			<ul className="divide-y divide-[var(--color-ink-100)] text-[13px]">
				{order.payments.map((entry) => (
					<MoneyRow key={`p-${entry.id}`} label={`Paid · ${ORDER_MONEY_METHOD_LABELS[entry.method] ?? entry.method}`} date={entry.recordedAt} amount={formatPrice(entry.amount)} />
				))}
				{order.refunds.map((entry) => (
					<MoneyRow
						key={`r-${entry.id}`}
						label={`Refunded · ${ORDER_MONEY_METHOD_LABELS[entry.method] ?? entry.method}`}
						date={entry.recordedAt}
						amount={`− ${formatPrice(entry.amount)}`}
						isRefund
					/>
				))}
			</ul>
			<dl className="space-y-1 border-t border-[var(--color-ink-100)] px-4 py-3 text-[12.5px] md:px-5">
				<div className="flex items-center justify-between">
					<dt className="text-[var(--color-ink-500)]">Paid so far</dt>
					<dd className="tabular-nums font-semibold text-[var(--color-ink-900)]">{formatPrice(money.netPaidRupees)}</dd>
				</div>
				{money.balanceDueRupees > 0 && order.status !== "cancelled" && order.status !== "refunded" ? (
					<div className="flex items-center justify-between">
						<dt className="text-[var(--color-ink-500)]">{order.payment === "cod" ? "Cash due on delivery" : "Balance due"}</dt>
						<dd className="tabular-nums text-[var(--color-ink-800)]">{formatPrice(money.balanceDueRupees)}</dd>
					</div>
				) : null}
			</dl>
		</Card>
	);
}

function MoneyRow({ label, date, amount, isRefund }: { label: string; date: string; amount: string; isRefund?: boolean }) {
	return (
		<li className="flex items-center gap-3 px-4 py-3 md:px-5">
			<Receipt size={14} className="shrink-0 text-[var(--color-ink-400)]" />
			<div className="min-w-0 flex-1">
				<p className="font-medium text-[var(--color-ink-900)]">{label}</p>
				<p className="text-[11.5px] text-[var(--color-ink-500)]">{formatStorefrontDate(date)}</p>
			</div>
			<p className={classNames("tabular-nums font-semibold", isRefund ? "text-[var(--color-danger-700)]" : "text-[var(--color-ink-900)]")}>{amount}</p>
		</li>
	);
}
