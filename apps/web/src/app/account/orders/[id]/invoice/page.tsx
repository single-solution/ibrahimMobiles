import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Types } from "mongoose";
import { ArrowLeft } from "lucide-react";

import { connectDB, getStoreSettings, Order as OrderModel, type OrderAttributes, type WithTimestamps } from "@store/db";
import { buildInvoiceViewModel, formatStoreDate } from "@store/shared";

import { STOREFRONT_SHELL_CLASS } from "@/lib/layout/storefrontShell";
import { getVerifiedCustomer } from "@/lib/server/customerSession";

import { PrintButton } from "./_components/PrintButton";

interface InvoicePageProps {
	params: Promise<{ id: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: InvoicePageProps): Promise<Metadata> {
	const { id } = await params;
	return {
		title: `Invoice ${id}`,
		// Private / per-session page — keep out of search results.
		robots: { index: false, follow: false },
		description: `Printable invoice for order ${id}.`,
	};
}

/** Statuses with a meaningful invoice (confirmed or later, not cancelled). */
const NO_INVOICE_STATUSES = new Set(["pending-payment", "awaiting-confirmation", "cancelled"]);

/** Print only the invoice — hide the storefront chrome, chat bubble, etc. */
const PRINT_CSS = `@media print {
	body * { visibility: hidden !important; }
	#customer-invoice, #customer-invoice * { visibility: visible !important; }
	#customer-invoice { position: absolute; inset: 0 auto auto 0; width: 100%; padding: 0 !important; }
	[data-print-hide] { display: none !important; }
	@page { margin: 14mm; }
}`;

export default async function CustomerInvoicePage({ params }: InvoicePageProps) {
	const { id } = await params;
	const customer = await getVerifiedCustomer();
	if (!customer) {
		redirect(`/account/sign-in?next=${encodeURIComponent(`/account/orders/${id}/invoice`)}`);
	}
	if (!Types.ObjectId.isValid(customer.id)) {
		notFound();
	}

	await connectDB();
	const [order, settings] = await Promise.all([
		OrderModel.findOne({ customerId: new Types.ObjectId(customer.id), orderNumber: id }).lean<WithTimestamps<OrderAttributes>>(),
		getStoreSettings(),
	]);
	if (!order || NO_INVOICE_STATUSES.has(order.status)) {
		notFound();
	}

	const invoice = buildInvoiceViewModel(order, settings);
	const title = order.status === "refunded" ? "Invoice (refunded)" : order.status === "returned" ? "Invoice (returned)" : "Invoice";

	return (
		<div className={`${STOREFRONT_SHELL_CLASS} pb-24 pt-4 md:pb-16 md:pt-10`}>
			<style>{PRINT_CSS}</style>
			<div data-print-hide className="mb-4 flex flex-wrap items-center justify-between gap-3">
				<Link
					href={`/account/orders/${encodeURIComponent(invoice.orderNumber)}`}
					className="tap inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-ink-500)] hover:text-[var(--color-ink-800)]"
				>
					<ArrowLeft size={13} />
					Back to order
				</Link>
				<PrintButton />
			</div>

			<article
				id="customer-invoice"
				className="mx-auto max-w-3xl rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-6 text-[var(--color-ink-900)] md:p-8"
			>
				<header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-ink-100)] pb-4">
					<div>
						<h1 className="text-2xl font-bold uppercase tracking-widest">{title}</h1>
						<p className="mt-1 text-sm text-[var(--color-ink-500)]">Order #{invoice.orderNumber}</p>
					</div>
					<div className="text-right text-sm">
						{invoice.store.logoUrl ? (
							// eslint-disable-next-line @next/next/no-img-element -- print view; storage-hosted brand logo
							<img src={invoice.store.logoUrl} alt={invoice.store.name} className="mb-2 ml-auto h-10 w-auto object-contain" />
						) : null}
						<p className="text-lg font-bold">{invoice.store.name}</p>
						{invoice.store.addressLines.map((line) => (
							<p key={line} className="text-[var(--color-ink-500)]">
								{line}
							</p>
						))}
						{invoice.store.siteHost ? <p className="text-[var(--color-ink-500)]">{invoice.store.siteHost}</p> : null}
						{invoice.store.contact.length > 0 ? <p className="text-[var(--color-ink-500)]">{invoice.store.contact.join(" · ")}</p> : null}
					</div>
				</header>

				<section className="mb-6 grid gap-6 text-sm sm:grid-cols-2">
					<div>
						<h2 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--color-ink-500)]">{invoice.billedTo.heading}</h2>
						<p className="font-semibold">{invoice.billedTo.name}</p>
						{invoice.billedTo.phone ? <p className="text-[var(--color-ink-700)]">{invoice.billedTo.phone}</p> : null}
						{invoice.billedTo.addressLine ? <p className="mt-1 text-[var(--color-ink-700)]">{invoice.billedTo.addressLine}</p> : null}
					</div>
					<div className="sm:text-right">
						<h2 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--color-ink-500)]">Order details</h2>
						<p className="text-[var(--color-ink-700)]">Date: {invoice.placedAt ? formatStoreDate(invoice.placedAt) : "—"}</p>
						<p className="text-[var(--color-ink-700)]">Payment: {invoice.paymentLabel}</p>
						<p className="text-[var(--color-ink-700)]">Delivery: {invoice.deliveryLabel}</p>
					</div>
				</section>

				<div className="overflow-x-auto">
					<table className="w-full min-w-[520px] text-left text-sm">
						<thead>
							<tr className="border-b-2 border-[var(--color-ink-900)] text-[10px] uppercase tracking-[0.14em] text-[var(--color-ink-500)]">
								<th className="pb-2 font-semibold">Item</th>
								<th className="pb-2 text-center font-semibold">Warranty</th>
								<th className="pb-2 text-right font-semibold">Qty</th>
								<th className="pb-2 text-right font-semibold">Unit price</th>
								<th className="pb-2 text-right font-semibold">Total</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-[var(--color-ink-100)]">
							{invoice.lines.map((line, index) => (
								<tr key={`${line.name}-${index}`}>
									<td className="py-3 pr-2">
										<p className="font-semibold">{line.name}</p>
										{line.detail ? <p className="text-xs text-[var(--color-ink-500)]">{line.detail}</p> : null}
										{line.serials.length > 0 ? <p className="mt-0.5 font-mono text-[11px] text-[var(--color-ink-700)]">IMEI / S/N: {line.serials.join(", ")}</p> : null}
									</td>
									<td className="py-3 text-center text-xs text-[var(--color-ink-500)]">{line.warranty}</td>
									<td className="py-3 pl-2 text-right">{line.quantity}</td>
									<td className="py-3 pl-2 text-right">{line.unitPrice}</td>
									<td className="py-3 pl-2 text-right font-semibold">{line.lineTotal}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>

				<div className="mt-6 flex justify-end">
					<dl className="w-full max-w-xs space-y-1.5 text-sm">
						{invoice.totals.map((row) => (
							<div key={row.label} className={row.isTotal ? "mt-2 flex justify-between border-t-2 border-[var(--color-ink-900)] pt-2 text-base font-bold" : "flex justify-between"}>
								<dt className={row.isTotal ? undefined : "text-[var(--color-ink-500)]"}>{row.label}</dt>
								<dd>{row.value}</dd>
							</div>
						))}
					</dl>
				</div>

				<footer className="mt-10 border-t border-[var(--color-ink-100)] pt-5 text-center text-xs text-[var(--color-ink-500)]">
					<p>Thank you for shopping with {invoice.store.name}.</p>
					<p className="mt-1">Keep this invoice for warranty claims — warranty is tied to the IMEI / serial numbers listed above.</p>
				</footer>
			</article>
		</div>
	);
}
