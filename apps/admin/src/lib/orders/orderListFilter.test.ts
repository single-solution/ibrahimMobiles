import { describe, expect, it } from "vitest";

import { storeDateKeyToStart, storeDateRangeBounds } from "../server/dashboardDateBounds";
import { buildOrderListFilter, countActiveOrderFilters, orderListParamsToQuery, parseOrderListParams } from "./orderListFilter";

describe("parseOrderListParams", () => {
	it("keeps only valid values", () => {
		const params = parseOrderListParams(
			new URLSearchParams("status=confirmed,bogus,packed,confirmed&payment=cod&delivery=drone&city=%20Lahore%20&from=2026-09-01&to=nope&customerId=xyz"),
		);
		expect(params.statuses).toEqual(["confirmed", "packed"]);
		expect(params.payment).toBe("cod");
		expect(params.delivery).toBeNull();
		expect(params.city).toBe("Lahore");
		expect(params.from).toBe("2026-09-01");
		expect(params.to).toBeNull();
		expect(params.customerId).toBeNull();
		expect(countActiveOrderFilters(params)).toBe(4);
	});

	it("round-trips to URL params", () => {
		const params = parseOrderListParams({ status: "delivered", query: "IM-2026", from: "2026-09-01", to: "2026-09-30" });
		expect(orderListParamsToQuery(params)).toEqual({ status: "delivered", query: "IM-2026", from: "2026-09-01", to: "2026-09-30" });
	});
});

describe("store-zone date bounds", () => {
	it("starts a store day at local midnight (default Asia/Karachi = UTC+5)", () => {
		expect(storeDateKeyToStart("2026-09-30")?.toISOString()).toBe("2026-09-29T19:00:00.000Z");
		expect(storeDateKeyToStart("2026-02-30")).toBeNull();
		expect(storeDateKeyToStart("garbage")).toBeNull();
	});

	it("makes the end date inclusive and swaps reversed ranges", () => {
		const { start, end } = storeDateRangeBounds("2026-09-01", "2026-09-30");
		expect(start?.toISOString()).toBe("2026-08-31T19:00:00.000Z");
		expect(end?.toISOString()).toBe("2026-09-30T19:00:00.000Z");
		const swapped = storeDateRangeBounds("2026-09-30", "2026-09-01");
		expect(swapped.start?.toISOString()).toBe("2026-08-31T19:00:00.000Z");
		expect(swapped.end?.toISOString()).toBe("2026-09-30T19:00:00.000Z");
	});
});

describe("buildOrderListFilter", () => {
	it("uses indexed phone-digit equality for a full number", () => {
		expect(buildOrderListFilter(parseOrderListParams({ query: "0320-4862403" }))).toEqual({ phoneDigits: "3204862403" });
	});

	it("combines filters with $and", () => {
		const filter = buildOrderListFilter(parseOrderListParams({ status: "confirmed,packed", payment: "cod", city: "Lahore", from: "2026-09-01" }));
		expect(filter).toEqual({
			$and: [
				{ status: { $in: ["confirmed", "packed"] } },
				{ payment: "cod" },
				{ $or: [{ "address.city": { $regex: "^Lahore$", $options: "i" } }, { "customerSnapshot.city": { $regex: "^Lahore$", $options: "i" } }] },
				{ placedAt: { $gte: new Date("2026-08-31T19:00:00.000Z") } },
			],
		});
	});

	it("text search adds partial phone digits", () => {
		const filter = buildOrderListFilter(parseOrderListParams({ query: "2403" })) as { $or: Record<string, unknown>[] };
		expect(filter.$or).toContainEqual({ phoneDigits: { $regex: "2403" } });
		expect(filter.$or).toContainEqual({ orderNumber: { $regex: "2403", $options: "i" } });
		expect(buildOrderListFilter(parseOrderListParams({}))).toEqual({});
	});
});
