import { requireSession } from "@/lib/api/requireSession";
import { readListOptions, type ListResponse } from "@/lib/api/listOptions";
import { ok } from "@store/shared";
import { buildOrderListFilter, parseOrderListParams } from "@/lib/orders/orderListFilter";
import { summariseOrder, type OrderLean } from "@/lib/serializers/order";
import type { AdminOrderSummary } from "@/types/models";
import { connectDB, handleMongoError, Order } from "@store/db";

export async function GET(request: Request) {
	const { response } = await requireSession("order_view");
	if (response) {
		return response;
	}

	try {
		await connectDB();
		const { page, limit, skip } = readListOptions(request);
		// Search (phone-normalized), status multi, payment, delivery, city and
		// store-zone date range — same builder as the SSR seed and CSV export.
		const filter = buildOrderListFilter(parseOrderListParams(new URL(request.url).searchParams));

		const [docs, total] = await Promise.all([Order.find(filter).sort({ placedAt: -1 }).skip(skip).limit(limit).lean<OrderLean[]>(), Order.countDocuments(filter)]);

		const payload: ListResponse<AdminOrderSummary> = {
			items: docs.map(summariseOrder),
			total,
			page,
			limit,
		};
		return ok(payload);
	} catch (error) {
		return handleMongoError(error);
	}
}
