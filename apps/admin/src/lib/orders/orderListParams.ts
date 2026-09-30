/**
 * Client-safe order-list URL params (no DB imports) — used by the orders
 * workspace UI and re-exported by `orderListFilter.ts` for the server.
 */

export const ORDER_DELIVERY_FILTERS = ["courier", "pickup"] as const;

/** Every URL param the order list understands (for SSR seeds and link building). */
export const ORDER_LIST_PARAM_KEYS = ["query", "status", "payment", "delivery", "city", "from", "to", "customerId"] as const;

export interface OrderListFilterParams {
	search: string;
	statuses: string[];
	payment: string | null;
	delivery: string | null;
	city: string | null;
	from: string | null;
	to: string | null;
	customerId: string | null;
}

/** The URL params for a filter set (drops empties) — used for links and exports. */
export function orderListParamsToQuery(params: Partial<OrderListFilterParams>): Record<string, string> {
	const out: Record<string, string> = {};
	if (params.search) out.query = params.search;
	if (params.statuses && params.statuses.length > 0) out.status = params.statuses.join(",");
	if (params.payment) out.payment = params.payment;
	if (params.delivery) out.delivery = params.delivery;
	if (params.city) out.city = params.city;
	if (params.from) out.from = params.from;
	if (params.to) out.to = params.to;
	if (params.customerId) out.customerId = params.customerId;
	return out;
}

/** How many narrowing filters (besides search) are active — for the filter badge. */
export function countActiveOrderFilters(params: OrderListFilterParams): number {
	return [params.statuses.length > 0, params.payment, params.delivery, params.city, params.from || params.to].filter(Boolean).length;
}
