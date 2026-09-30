import type { Metadata } from "next";
import { formatStoreDateTime, formatStoreNumber } from "@store/shared";

import { aggregatePickList } from "@/lib/orders/pickList";
import { requirePagePermission } from "@/lib/server/requirePageSession";
import type { AdminPageSearchParams } from "@/lib/server/searchParams";

import { loadPrintOrders } from "../_components/loadPrintOrders";
import { PrintToolbar } from "../_components/PrintToolbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pick list" };

/** Aggregated SKUs across the selected orders (`/orders/print/pick-list?ids=a,b`). */
export default async function PickListPage({ searchParams }: { searchParams: Promise<AdminPageSearchParams> }) {
	await requirePagePermission("order_view", "/orders");
	const params = await searchParams;
	const orders = await loadPrintOrders(params.ids);
	const rows = aggregatePickList(orders);
	const totalUnits = rows.reduce((sum, row) => sum + row.quantity, 0);

	return (
		<div className="min-h-screen bg-white text-black">
			<PrintToolbar title="Pick list" count={orders.length} />
			<section className="mx-auto max-w-4xl px-8 py-4">
				<header className="flex items-end justify-between gap-4 border-b-2 border-print-900 pb-3">
					<div>
						<h1 className="text-2xl font-bold uppercase tracking-widest text-print-900">Pick list</h1>
						<p className="mt-1 text-sm text-print-700">
							{formatStoreNumber(orders.length)} orders · {formatStoreNumber(rows.length)} SKUs · {formatStoreNumber(totalUnits)} units
						</p>
					</div>
					<p className="text-xs text-print-500">Printed {formatStoreDateTime(new Date(), { dateStyle: "medium", timeStyle: "short" })}</p>
				</header>
				{rows.length === 0 ? (
					<p className="py-10 text-center text-sm text-print-500">No orders selected. Pick orders on the Orders screen, then choose “Pick list”.</p>
				) : (
					<table className="mt-4 w-full text-left text-sm">
						<thead>
							<tr className="border-b border-print-900 text-[10px] uppercase tracking-[0.14em] text-print-500">
								<th className="w-8 pb-2 font-semibold" aria-label="Picked" />
								<th className="pb-2 font-semibold">Product</th>
								<th className="pb-2 font-semibold">Variant</th>
								<th className="w-14 pb-2 text-right font-semibold">Qty</th>
								<th className="pb-2 pl-4 font-semibold">Orders</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-print-200 align-top">
							{rows.map((row) => (
								<tr key={row.key} className="break-inside-avoid">
									<td className="py-2">
										<span className="inline-block size-4 border border-print-700" aria-hidden />
									</td>
									<td className="py-2 font-semibold text-print-900">{row.productName}</td>
									<td className="py-2 text-print-700">{[row.gradeLabel, row.variantSummary].filter(Boolean).join(" · ")}</td>
									<td className="py-2 text-right text-base font-bold tabular-nums">{formatStoreNumber(row.quantity)}</td>
									<td className="py-2 pl-4 font-mono text-xs text-print-700">{row.orderNumbers.join(", ")}</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</section>
		</div>
	);
}
