/**
 * GET /api/orders/export?<order list filters> — streamed CSV, one row per
 * order, with the same filters as the orders workspace (search, status
 * multi, payment, delivery, city, store-zone date range). Needs `order_view`
 * + `data_export`; `no-store`; every export is audit-logged.
 */
import { connectDB, Order } from "@store/db";
import { csvDataRow, csvHeaderRow, getPaymentMethodLabel, netOrderRevenueRupees, orderRefundedRupees, type CsvColumn } from "@store/shared";

import { csvFilename, streamCsvResponse } from "@/lib/csv/csvResponse";
import { csvStoreDateTime, csvWholeNumber } from "@/lib/csv/csvFormat";
import { recordExport, requireExportSession } from "@/lib/csv/exportGuard";
import { buildOrderListFilter, orderListParamsToQuery, parseOrderListParams } from "@/lib/orders/orderListFilter";
import type { OrderLean } from "@/lib/serializers/order";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CURSOR_BATCH_SIZE = 500;

const ORDER_COLUMNS: CsvColumn<OrderLean>[] = [
	{ header: "order_number", value: (order) => order.orderNumber },
	{ header: "placed_at", value: (order) => csvStoreDateTime(order.placedAt) },
	{ header: "status", value: (order) => order.status },
	{ header: "payment", value: (order) => getPaymentMethodLabel(order.payment) },
	{ header: "delivery", value: (order) => order.delivery },
	{ header: "customer_name", value: (order) => order.customerSnapshot?.name },
	{ header: "customer_phone", value: (order) => order.customerSnapshot?.phoneNumber },
	{ header: "recipient_name", value: (order) => order.address?.recipientName },
	{ header: "recipient_phone", value: (order) => order.address?.phoneNumber },
	{ header: "city", value: (order) => order.address?.city || order.customerSnapshot?.city },
	{ header: "area", value: (order) => order.address?.area },
	{ header: "street", value: (order) => order.address?.street },
	{ header: "postal_code", value: (order) => order.address?.postalCode },
	{ header: "units", value: (order) => (order.items ?? []).reduce((sum, line) => sum + (line.quantity ?? 0), 0) },
	{
		header: "items",
		value: (order) => (order.items ?? []).map((line) => `${line.quantity}x ${line.productName}${line.variantSummary ? ` (${line.variantSummary})` : ""}`).join("; "),
	},
	{ header: "subtotal", value: (order) => csvWholeNumber(order.totals?.subtotalRupees) },
	{ header: "discount", value: (order) => csvWholeNumber(order.totals?.discountRupees) },
	{ header: "shipping", value: (order) => csvWholeNumber(order.totals?.shippingRupees) },
	{ header: "payment_surcharge", value: (order) => csvWholeNumber(order.totals?.paymentSurchargeRupees) },
	{ header: "points_redeemed", value: (order) => order.pointsRedeemed ?? 0 },
	{ header: "total", value: (order) => csvWholeNumber(order.totals?.totalRupees) },
	{ header: "refunded", value: (order) => csvWholeNumber(orderRefundedRupees(order)) },
	{ header: "net_revenue", value: (order) => csvWholeNumber(netOrderRevenueRupees(order)) },
	{ header: "courier", value: (order) => order.courier },
	{ header: "tracking_number", value: (order) => order.trackingNumber },
];

export async function GET(request: Request) {
	const { actor, response } = await requireExportSession("order_view");
	if (response) {
		return response;
	}

	const params = parseOrderListParams(new URL(request.url).searchParams);
	const filter = buildOrderListFilter(params);
	await connectDB();

	async function* rows(): AsyncGenerator<string> {
		yield csvHeaderRow(ORDER_COLUMNS);
		const cursor = Order.find(filter).sort({ placedAt: -1 }).lean<OrderLean[]>().cursor({ batchSize: CURSOR_BATCH_SIZE });
		try {
			for await (const order of cursor) {
				yield csvDataRow(ORDER_COLUMNS, order as unknown as OrderLean);
			}
		} finally {
			await cursor.close();
		}
	}

	recordExport(actor, "order", "Orders CSV", new URLSearchParams(orderListParamsToQuery(params)).toString() || "all orders");
	return streamCsvResponse(csvFilename("orders"), rows());
}
