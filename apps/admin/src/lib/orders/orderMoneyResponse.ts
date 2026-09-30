import { loadSerialRequiredItemIds } from "@/lib/orders/serialRequirements";
import { toOrderResponse, type OrderLean } from "@/lib/serializers/order";

/**
 * Order DTO returned by the payment / refund endpoints — same shape as
 * `GET /api/orders/[id]` (incl. per-line `requiresSerial`) so the detail panel
 * can swap it in place.
 */
export async function toOrderDetailResponse(doc: OrderLean) {
	const order = toOrderResponse(doc);
	const required = await loadSerialRequiredItemIds(doc.items ?? []).catch(() => new Set<string>());
	return { ...order, items: order.items.map((line) => ({ ...line, requiresSerial: required.has(line.id) })) };
}
