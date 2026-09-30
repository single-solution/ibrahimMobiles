import { describe, expect, it } from "vitest";
import { nextFocusIndex } from "./useFocusTrap";

describe("nextFocusIndex", () => {
	it("focuses the container when there is nothing focusable", () => {
		expect(nextFocusIndex(-1, 0, false)).toBe(-1);
		expect(nextFocusIndex(-1, 0, true)).toBe(-1);
	});

	it("wraps forward from the last element to the first", () => {
		expect(nextFocusIndex(2, 3, false)).toBe(0);
	});

	it("wraps backward from the first element to the last", () => {
		expect(nextFocusIndex(0, 3, true)).toBe(2);
	});

	it("lets the browser handle Tab between middle elements", () => {
		expect(nextFocusIndex(0, 3, false)).toBeNull();
		expect(nextFocusIndex(1, 3, false)).toBeNull();
		expect(nextFocusIndex(1, 3, true)).toBeNull();
		expect(nextFocusIndex(2, 3, true)).toBeNull();
	});

	it("pulls focus back in when it is on the container or outside", () => {
		expect(nextFocusIndex(-1, 3, false)).toBe(0);
		expect(nextFocusIndex(-1, 3, true)).toBe(2);
	});

	it("keeps focus on the only element", () => {
		expect(nextFocusIndex(0, 1, false)).toBe(0);
		expect(nextFocusIndex(0, 1, true)).toBe(0);
	});
});
