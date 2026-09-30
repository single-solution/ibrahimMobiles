import { notFound } from "next/navigation";
import { Order, connectDB, getStoreSettings } from "@store/db";
import { buildInvoiceViewModel, formatStoreDate, isValidId } from "@store/shared";
import { requirePagePermission } from "@/lib/server/requirePageSession";
import type { OrderLean } from "@/lib/serializers/order";
import { AutoPrint } from "./_components/AutoPrint";
import { InvoicePaymentsSummary } from "./_components/InvoicePaymentsSummary";

export default async function InvoicePage(props: { params: Promise<{ id: string }> }) {
	await requirePagePermission("order_view", "/orders");
	const params = await props.params;

	// Malformed ids would make Mongoose throw a CastError (500) — treat as 404.
	if (!isValidId(params.id)) {
		notFound();
	}

	await connectDB();
	const [order, store] = await Promise.all([Order.findById(params.id).lean<OrderLean>(), getStoreSettings()]);

	if (!order) {
		return notFound();
	}

	// Warranty, grade, payment label, recipient and branding all come from the
	// order's placement snapshots + store settings (see `buildInvoiceViewModel`).
	const invoice = buildInvoiceViewModel(order, store);
	const hasSerials = invoice.lines.some((line) => line.serials.length > 0);

	return (
		<div className="mx-auto max-w-3xl bg-white p-8 text-black print:p-0">
			<div className="mb-8 flex items-start justify-between border-b border-print-200 pb-4">
				<div>
					<h1 className="text-3xl font-bold uppercase tracking-widest text-print-900">Invoice</h1>
					<p className="mt-1 text-sm text-print-500">Order #{invoice.orderNumber}</p>
				</div>
				<div className="text-right">
					{invoice.store.logoUrl ? (
						// eslint-disable-next-line @next/next/no-img-element -- print view; storage-hosted brand logo
						<img src={invoice.store.logoUrl} alt={invoice.store.name} className="mb-2 ml-auto h-10 w-auto object-contain" />
					) : null}
					<p className="text-xl font-bold">{invoice.store.name}</p>
					{invoice.store.tagline ? <p className="text-sm text-print-500">{invoice.store.tagline}</p> : null}
					{invoice.store.addressLines.map((line) => (
						<p key={line} className="text-sm text-print-500">
							{line}
						</p>
					))}
					{invoice.store.siteHost ? <p className="text-sm text-print-500">{invoice.store.siteHost}</p> : null}
					{invoice.store.contact.length > 0 ? <p className="text-sm text-print-500">{invoice.store.contact.join(" · ")}</p> : null}
				</div>
			</div>

			<div className="mb-8 grid grid-cols-2 gap-8">
				<div>
					<h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-print-500">{invoice.billedTo.heading}</h2>
					<p className="font-semibold text-print-900">{invoice.billedTo.name}</p>
					{invoice.billedTo.phone ? <p className="text-sm text-print-700">{invoice.billedTo.phone}</p> : null}
					{invoice.billedTo.addressLine ? <p className="mt-1 text-sm leading-relaxed text-print-700">{invoice.billedTo.addressLine}</p> : null}
				</div>
				<div className="text-right">
					<h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-print-500">Order Details</h2>
					<p className="text-sm text-print-700">
						<span className="font-medium">Date:</span> {invoice.placedAt ? formatStoreDate(invoice.placedAt) : "—"}
					</p>
					<p className="text-sm text-print-700">
						<span className="font-medium">Payment:</span> {invoice.paymentLabel}
					</p>
					<p className="text-sm text-print-700">
						<span className="font-medium">Delivery:</span> {invoice.deliveryLabel}
					</p>
				</div>
			</div>

			<div className="mb-8">
				<table className="w-full text-left text-sm text-print-800">
					<thead>
						<tr className="border-b-2 border-print-900 text-[10px] uppercase tracking-[0.14em] text-print-500">
							<th className="pb-2 font-semibold">Item</th>
							<th className="pb-2 text-center font-semibold">Warranty</th>
							<th className="pb-2 text-right font-semibold">Qty</th>
							<th className="pb-2 text-right font-semibold">Unit Price</th>
							<th className="pb-2 text-right font-semibold">Total</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-print-200">
						{invoice.lines.map((line, index) => (
							<tr key={`${line.name}-${index}`}>
								<td className="py-3 pr-2">
									<p className="font-semibold text-print-900">{line.name}</p>
									{line.detail ? <p className="text-xs text-print-500">{line.detail}</p> : null}
									{line.serials.length > 0 ? <p className="mt-0.5 font-mono text-[11px] text-print-700">IMEI / S/N: {line.serials.join(", ")}</p> : null}
								</td>
								<td className="py-3 text-center text-xs text-print-500">{line.warranty}</td>
								<td className="py-3 pl-2 text-right font-medium">{line.quantity}</td>
								<td className="py-3 pl-2 text-right">{line.unitPrice}</td>
								<td className="py-3 pl-2 text-right font-semibold text-print-900">{line.lineTotal}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>

			<div className="flex justify-end">
				<div className="w-72 space-y-2 text-sm text-print-800">
					{invoice.totals.map((row) =>
						row.isTotal ? (
							<div key={row.label} className="mt-2 flex justify-between border-t-2 border-print-900 pt-2 text-lg font-bold text-print-900">
								<span>{row.label}</span>
								<span>{row.value}</span>
							</div>
						) : (
							<div key={row.label} className="flex justify-between">
								<span className="text-print-500">{row.label}</span>
								<span>{row.value}</span>
							</div>
						),
					)}
				</div>
			</div>

			<InvoicePaymentsSummary totalRupees={order.totals?.totalRupees ?? 0} payments={order.payments} refunds={order.refunds} isCashOnDelivery={order.payment === "cod"} />

			<div className="mt-16 border-t border-print-200 pt-8 text-center text-xs text-print-500 print:mt-32">
				<p>Thank you for shopping with {invoice.store.name}!</p>
				<p className="mt-1">
					For support or warranty claims, please contact us with this invoice{hasSerials ? " — warranty applies to the IMEI / serial numbers listed above" : ""}.
				</p>
			</div>

			<AutoPrint />
		</div>
	);
}
