import { describe, expect, it } from "vitest";

import { buildTrackingUrl, DEFAULT_COURIERS, DEFAULT_COURIERS_JSON, parseCourierList, resolveOrderTracking, serializeCourierList, validateCourierList } from "./couriers";

describe("parseCourierList", () => {
	it("falls back to defaults for blank or malformed JSON", () => {
		expect(parseCourierList("")).toEqual(DEFAULT_COURIERS);
		expect(parseCourierList("{nope")).toEqual(DEFAULT_COURIERS);
		expect(parseCourierList(DEFAULT_COURIERS_JSON)).toEqual(DEFAULT_COURIERS);
	});

	it("drops invalid rows, duplicate slugs and unsafe URLs", () => {
		const list = parseCourierList(
			JSON.stringify([
				{ name: "A", slug: "a", trackingUrlTemplate: "https://a.example/{{tracking}}" },
				{ name: "A again", slug: "a" },
				{ name: "" },
				{ name: "Evil", trackingUrlTemplate: "javascript:alert(1)//{{tracking}}" },
			]),
		);
		expect(list).toEqual([
			{ name: "A", slug: "a", trackingUrlTemplate: "https://a.example/{{tracking}}" },
			{ name: "Evil", slug: "evil", trackingUrlTemplate: "" },
		]);
	});

	it("keeps an intentionally empty list", () => {
		expect(parseCourierList("[]")).toEqual([]);
	});
});

describe("validateCourierList", () => {
	it("accepts the defaults", () => {
		expect(validateCourierList(DEFAULT_COURIERS)).toBeNull();
	});
	it("rejects missing tokens, non-https URLs and duplicates", () => {
		expect(validateCourierList([{ name: "A", trackingUrlTemplate: "https://a.example/track" }])).toMatch(/\{\{tracking\}\}/);
		expect(validateCourierList([{ name: "A", trackingUrlTemplate: "http://a.example/{{tracking}}" }])).toMatch(/https/);
		expect(validateCourierList([{ name: "A" }, { name: "a" }])).toMatch(/share/);
		expect(validateCourierList("x")).not.toBeNull();
	});
});

describe("tracking URLs", () => {
	it("encodes the tracking number", () => {
		expect(buildTrackingUrl("https://c.example/t?cn={{tracking}}", " AB 12/3 ")).toBe("https://c.example/t?cn=AB%2012%2F3");
		expect(buildTrackingUrl("https://c.example/t", "1")).toBe("");
		expect(buildTrackingUrl("", "1")).toBe("");
		expect(buildTrackingUrl("https://c.example/{{tracking}}", "")).toBe("");
	});

	it("resolves order tracking even when the courier was removed", () => {
		expect(resolveOrderTracking(DEFAULT_COURIERS, "tcs", "99")).toEqual({
			courierSlug: "tcs",
			courierName: "TCS",
			trackingNumber: "99",
			trackingUrl: "https://www.tcsexpress.com/track/99",
		});
		expect(resolveOrderTracking([], "gone", "99")).toEqual({ courierSlug: "gone", courierName: "gone", trackingNumber: "99", trackingUrl: undefined });
	});

	it("serializes normalised rows", () => {
		expect(JSON.parse(serializeCourierList([{ name: " X ", slug: "X Y", trackingUrlTemplate: "" }]))).toEqual([{ name: "X", slug: "x-y", trackingUrlTemplate: "" }]);
	});
});
