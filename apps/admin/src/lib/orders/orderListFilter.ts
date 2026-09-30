/**
 * Admin order list filters — one parser + Mongo filter builder shared by the
 * SSR seed (`loadAdminOrdersPage`), the paginated `GET /api/orders`, the CSV
 * export and the bulk tools, so every surface filters identically.
 *
 * URL shape (all optional, URL-synced by the orders workspace):
 *   query     free text / phone search (phone-normalized, last 10 digits)
 *   status    one status or a comma list (`confirmed,packed`)
 *   payment   `bank-transfer` | `cod` | …
 *   delivery  `courier` | `pickup`
 *   city      exact city (case-insensitive) on the delivery address or customer
 *   from, to  inclusive store-calendar dates `YYYY-MM-DD` (store time zone) on `placedAt`
 *   customerId
 */
import { ORDER_STATUSES, PAYMENT_METHODS } from "@store/db";
import { buildPhoneSearchClauses, escapeRegex, isValidId, MAX_INPUT_LENGTH, parsePhoneSearch } from "@store/shared";

import { storeDateRangeBounds } from "../server/dashboardDateBounds";
import { ORDER_DELIVERY_FILTERS, type OrderListFilterParams } from "./orderListParams";

export { countActiveOrderFilters, ORDER_DELIVERY_FILTERS, ORDER_LIST_PARAM_KEYS, orderListParamsToQuery, type OrderListFilterParams } from "./orderListParams";

const STATUS_SET = new Set<string>(ORDER_STATUSES);
const PAYMENT_SET = new Set<string>(PAYMENT_METHODS);
const DELIVERY_SET = new Set<string>(ORDER_DELIVERY_FILTERS);
const CITY_MAX_LENGTH = 80;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type ParamSource = URLSearchParams | Record<string, string | string[] | undefined>;

function readParam(source: ParamSource, key: string): string {
	if (source instanceof URLSearchParams) {
		return source.get(key) ?? "";
	}
	const raw = source[key];
	return (Array.isArray(raw) ? raw[0] : raw) ?? "";
}

/** Parse + validate the filter params (unknown values are dropped, never trusted). */
export function parseOrderListParams(source: ParamSource): OrderListFilterParams {
	const statuses = [
		...new Set(
			readParam(source, "status")
				.split(",")
				.map((status) => status.trim())
				.filter((status) => STATUS_SET.has(status)),
		),
	];
	const payment = readParam(source, "payment").trim();
	const delivery = readParam(source, "delivery").trim();
	const city = readParam(source, "city").trim().slice(0, CITY_MAX_LENGTH);
	const from = readParam(source, "from").trim();
	const to = readParam(source, "to").trim();
	const customerId = readParam(source, "customerId").trim();
	return {
		search: readParam(source, "query").trim().slice(0, MAX_INPUT_LENGTH),
		statuses,
		payment: PAYMENT_SET.has(payment) ? payment : null,
		delivery: DELIVERY_SET.has(delivery) ? delivery : null,
		city: city || null,
		from: DATE_KEY_PATTERN.test(from) ? from : null,
		to: DATE_KEY_PATTERN.test(to) ? to : null,
		customerId: customerId && isValidId(customerId) ? customerId : null,
	};
}

function searchClause(search: string): Record<string, unknown> | null {
	if (!search) {
		return null;
	}
	const phone = parsePhoneSearch(search);
	const phoneClauses = buildPhoneSearchClauses(phone, { digitsField: "phoneDigits" });
	if (phone.fingerprint) {
		// Full number → equality on the indexed normalized digits only.
		return phoneClauses.length === 1 ? phoneClauses[0] : { $or: phoneClauses };
	}
	const pattern = escapeRegex(search);
	const textClauses: Record<string, unknown>[] = [
		{ orderNumber: { $regex: pattern, $options: "i" } },
		{ "customerSnapshot.name": { $regex: pattern, $options: "i" } },
		{ "customerSnapshot.city": { $regex: pattern, $options: "i" } },
		{ "address.recipientName": { $regex: pattern, $options: "i" } },
	];
	if (!phone.partialDigits) {
		textClauses.push({ "customerSnapshot.phoneNumber": { $regex: pattern, $options: "i" } });
	}
	return { $or: [...textClauses, ...phoneClauses] };
}

/** Mongo filter for a parsed param set. */
export function buildOrderListFilter(params: OrderListFilterParams): Record<string, unknown> {
	const and: Record<string, unknown>[] = [];
	const search = searchClause(params.search);
	if (search) and.push(search);
	if (params.statuses.length === 1) {
		and.push({ status: params.statuses[0] });
	} else if (params.statuses.length > 1) {
		and.push({ status: { $in: params.statuses } });
	}
	if (params.payment) and.push({ payment: params.payment });
	if (params.delivery) and.push({ delivery: params.delivery });
	if (params.city) {
		const exactCity = { $regex: `^${escapeRegex(params.city)}$`, $options: "i" };
		and.push({ $or: [{ "address.city": exactCity }, { "customerSnapshot.city": exactCity }] });
	}
	const { start, end } = storeDateRangeBounds(params.from, params.to);
	if (start || end) {
		and.push({ placedAt: { ...(start ? { $gte: start } : {}), ...(end ? { $lt: end } : {}) } });
	}
	if (params.customerId) and.push({ customerId: params.customerId });

	if (and.length === 0) return {};
	if (and.length === 1) return and[0];
	return { $and: and };
}
