import type { Metadata } from "next";
import { getStoreSettings } from "@store/db";
import { formatCurrencyAmount, formatStoreDate, getPaymentMethodLabel, parseCourierList } from "@store/shared";

import { formatOrderAddressLine } from "@/lib/orders/formatOrderAddress";
import { codAmountToCollect, serialSlots } from "@/lib/orders/pickList";
import { requirePagePermission } from "@/lib/server/requirePageSession";
import type { AdminPageSearchParams } from "@/lib/server/searchParams";

import { loadPrintOrders } from "../_components/loadPrintOrders";
import { PrintToolbar } from "../_components/PrintToolbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Packing slips" };

/**
 * One printable page per selected order (`/orders/print/packing-slips?ids=a,b`):
 * big order number (no barcode), recipient + address, items with variant /
 * grade / qty and an IMEI slot per unit (captured serials pre-filled), and the
 * cash the courier must collect for COD.
 */
export default async function PackingSlipsPage({ searchParams }: { searchParams: Promise<AdminPageSearchParams> }) {
	await requirePagePermission("order_view", "/orders");
	const params = await searchParams;
	const [orders, store] = await Promise.all([loadPrintOrders(params.ids), getStoreSettings()]);
	const couriers = parseCourierList(store.couriersJson);

	return (
		<div className="min-h-screen bg-white text-black">
			<PrintToolbar title="Packing slips" count={orders.length} />
			{orders.length === 0 ? (
				<p className="px-6 py-10 text-center text-sm text-print-500">No orders selected. Pick orders on the Orders screen, then choose “Packing slips”.</p>
			) : null}
			{orders.map((order) => {
				const recipientName = order.address?.recipientName || order.customerSnapshot?.name || "Customer";
				const recipientPhone = order.address?.phoneNumber || order.customerSnapshot?.phoneNumber || "";
				const addressLine = order.delivery === "pickup" ? "Store pickup" : formatOrderAddressLine(order.address) || order.customerSnapshot?.city || "";
				const courierName = order.courier ? (couriers.find((courier) => courier.slug === order.courier)?.name ?? order.courier) : "";
				const toCollect = codAmountToCollect(order);
				const unitCount = order.items.reduce((sum, line) => sum + line.quantity, 0);
				return (
					<section key={String(order._id)} className="print-page mx-auto max-w-3xl px-8 py-6">
						<header className="flex items-start justify-between gap-6 border-b-2 border-print-900 pb-4">
							<div>
								<p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-print-500">Packing slip</p>
								<p className="mt-1 font-mono text-4xl font-bold tracking-wider text-print-900">{order.orderNumber}</p>
								<p className="mt-1 text-sm text-print-700">Placed {formatStoreDate(order.placedAt, { day: "numeric", month: "short", year: "numeric" })}</p>
							</div>
							<div className="text-right text-sm text-print-700">
								<p className="text-base font-bold text-print-900">{store.siteName}</p>
								{store.supportPhone.trim() ? <p>{store.supportPhone.trim()}</p> : null}
							</div>
						</header>

						<div className="mt-5 grid grid-cols-2 gap-6 text-sm">
							<div>
								<h2 className="text-[10px] font-bold uppercase tracking-[0.16em] text-print-500">Deliver to</h2>
								<p className="mt-1 text-lg font-semibold text-print-900">{recipientName}</p>
								{recipientPhone ? <p className="font-mono text-base text-print-900">{recipientPhone}</p> : null}
								<p className="mt-1 leading-relaxed text-print-800">{addressLine}</p>
							</div>
							<div className="text-right">
								<h2 className="text-[10px] font-bold uppercase tracking-[0.16em] text-print-500">Shipping</h2>
								<p className="mt-1 text-print-800">{order.delivery === "pickup" ? "Store pickup" : "Courier"}</p>
								{courierName ? <p className="text-print-800">{courierName}</p> : null}
								{order.trackingNumber ? <p className="font-mono text-print-900">{order.trackingNumber}</p> : null}
								<p className="mt-2 text-print-800">{getPaymentMethodLabel(order.payment)}</p>
							</div>
						</div>

						<div className={`mt-5 rounded-md border-2 px-4 py-3 ${toCollect > 0 ? "border-print-900" : "border-print-200"}`}>
							{order.payment === "cod" ? (
								<p className="flex items-baseline justify-between gap-4">
									<span className="text-sm font-bold uppercase tracking-[0.14em] text-print-700">Cash to collect</span>
									<span className="text-3xl font-bold tabular-nums text-print-900">{formatCurrencyAmount(toCollect)}</span>
								</p>
							) : (
								<p className="text-sm font-semibold text-print-800">Prepaid — nothing to collect on delivery.</p>
							)}
						</div>

						<table className="mt-5 w-full text-left text-sm">
							<thead>
								<tr className="border-b-2 border-print-900 text-[10px] uppercase tracking-[0.14em] text-print-500">
									<th className="pb-2 font-semibold">Item</th>
									<th className="w-12 pb-2 text-right font-semibold">Qty</th>
									<th className="w-72 pb-2 pl-4 font-semibold">IMEI / serial</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-print-200 align-top">
								{order.items.map((line) => (
									<tr key={String(line._id ?? line.variantId)}>
										<td className="py-2.5 pr-2">
											<p className="font-semibold text-print-900">{line.productName}</p>
											<p className="text-xs text-print-700">{[line.gradeLabel, line.variantSummary].filter(Boolean).join(" · ")}</p>
										</td>
										<td className="py-2.5 text-right text-base font-bold tabular-nums">{line.quantity}</td>
										<td className="py-2.5 pl-4">
											<ol className="space-y-1.5">
												{serialSlots(line).map((serial, index) => (
													<li key={index} className="flex items-end gap-2 text-xs text-print-700">
														<span className="w-4 tabular-nums">{index + 1}.</span>
														{serial ? (
															<span className="font-mono text-sm text-print-900">{serial}</span>
														) : (
															<span className="block h-4 flex-1 border-b border-dashed border-print-500" aria-label="IMEI to fill in" />
														)}
													</li>
												))}
											</ol>
										</td>
									</tr>
								))}
							</tbody>
						</table>

						<footer className="mt-6 flex items-center justify-between border-t border-print-200 pt-3 text-xs text-print-500">
							<span>
								{unitCount} unit{unitCount === 1 ? "" : "s"} · Packed by: ____________________
							</span>
							<span className="font-mono">{order.orderNumber}</span>
						</footer>
					</section>
				);
			})}
		</div>
	);
}
