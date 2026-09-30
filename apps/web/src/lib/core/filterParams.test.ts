import { describe, expect, it } from "vitest";

import { parseFiltersFromSearchParams } from "./filterParams";

describe("parseFiltersFromSearchParams attribute allowlist", () => {
	it("keeps well-formed attribute slugs", () => {
		const filters = parseFiltersFromSearchParams(new URLSearchParams("attr.storage=128gb,256gb&attr.pta-status=approved"));
		expect(filters.attributes).toEqual({ storage: ["128gb", "256gb"], "pta-status": ["approved"] });
	});

	it.each([
		["mongo operator", "attr.$where=1"],
		["dotted path", "attr.a.b=1"],
		["uppercase", "attr.Storage=1"],
		["underscore", "attr.a_b=1"],
		["too long", `attr.${"a".repeat(65)}=1`],
		["empty slug", "attr.=1"],
	])("drops %s", (_label, query) => {
		expect(parseFiltersFromSearchParams(new URLSearchParams(query)).attributes).toBeUndefined();
	});

	it("caps the number of attribute params", () => {
		const query = Array.from({ length: 30 }, (_, index) => `attr.a${index}=v`).join("&");
		expect(Object.keys(parseFiltersFromSearchParams(new URLSearchParams(query)).attributes ?? {})).toHaveLength(20);
	});

	it("works with record-shaped search params", () => {
		const filters = parseFiltersFromSearchParams({ "attr.color": ["blue", "red"], "attr.$ne": "x" });
		expect(filters.attributes).toEqual({ color: ["blue", "red"] });
	});
});
