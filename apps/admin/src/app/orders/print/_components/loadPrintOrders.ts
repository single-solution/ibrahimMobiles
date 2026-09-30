import { connectDB, Order } from "@store/db";
import { isValidId } from "@store/shared";

import { BULK_ORDER_LIMIT } from "@/lib/orders/bulkStatus";
import { parsePrintIds } from "@/lib/orders/pickList";
import type { OrderLean } from "@/lib/serializers/order";

/** Orders for `?ids=a,b,c`, in the order they were selected (max 100). */
export async function loadPrintOrders(rawIds: string | string[] | undefined): Promise<OrderLean[]> {
	const ids = parsePrintIds(rawIds, isValidId, BULK_ORDER_LIMIT);
	if (ids.length === 0) {
		return [];
	}
	await connectDB();
	const docs = await Order.find({ _id: { $in: ids } }).lean<OrderLean[]>();
	const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
	return ids.map((id) => byId.get(id)).filter((doc): doc is OrderLean => Boolean(doc));
}
