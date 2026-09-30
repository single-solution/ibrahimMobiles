import { describe, expect, it } from "vitest";

import { isOfferActiveSchedule, isOfferEligible, isOfferUsageExhausted } from "./offerSchedule";

/** Build an instant from Karachi wall-clock time (PKT = UTC+5, no DST). */
const pkt = (isoLocal: string) => new Date(`${isoLocal}+05:00`);

// 2026-09-30 is a Wednesday (day 3).
const WEDNESDAY = 3;
const THURSDAY = 4;

describe("isOfferUsageExhausted", () => {
	it("treats missing / zero limits as unlimited", () => {
		expect(isOfferUsageExhausted({})).toBe(false);
		expect(isOfferUsageExhausted({ usageLimit: 0, usageCount: 99 })).toBe(false);
	});

	it("exhausts exactly at the limit", () => {
		expect(isOfferUsageExhausted({ usageLimit: 3, usageCount: 2 })).toBe(false);
		expect(isOfferUsageExhausted({ usageLimit: 3, usageCount: 3 })).toBe(true);
	});
});

describe("isOfferActiveSchedule — dates", () => {
	it("is inclusive of the start and end instants", () => {
		const schedule = { startDate: new Date("2026-09-01T00:00:00Z"), endDate: new Date("2026-09-30T00:00:00Z") };
		expect(isOfferActiveSchedule(schedule, new Date("2026-08-31T23:59:59Z"))).toBe(false);
		expect(isOfferActiveSchedule(schedule, new Date("2026-09-01T00:00:00Z"))).toBe(true);
		expect(isOfferActiveSchedule(schedule, new Date("2026-09-30T00:00:00Z"))).toBe(true);
		expect(isOfferActiveSchedule(schedule, new Date("2026-09-30T00:00:01Z"))).toBe(false);
	});

	it("an empty schedule is always active", () => {
		expect(isOfferActiveSchedule({}, new Date())).toBe(true);
	});
});

describe("isOfferActiveSchedule — Asia/Karachi day and time", () => {
	it("uses the Karachi weekday, not the UTC one", () => {
		// 23:30 UTC Wednesday = 04:30 PKT Thursday.
		const instant = new Date("2026-09-30T23:30:00Z");
		expect(isOfferActiveSchedule({ daysOfWeek: [THURSDAY] }, instant)).toBe(true);
		expect(isOfferActiveSchedule({ daysOfWeek: [WEDNESDAY] }, instant)).toBe(false);
	});

	it("uses Karachi clock time for daily windows (inclusive bounds)", () => {
		const schedule = { startTime: "09:00", endTime: "17:00" };
		expect(isOfferActiveSchedule(schedule, pkt("2026-09-30T08:59:00"))).toBe(false);
		expect(isOfferActiveSchedule(schedule, pkt("2026-09-30T09:00:00"))).toBe(true);
		expect(isOfferActiveSchedule(schedule, pkt("2026-09-30T17:00:00"))).toBe(true);
		expect(isOfferActiveSchedule(schedule, pkt("2026-09-30T17:01:00"))).toBe(false);
		// 04:00 UTC is 09:00 PKT — would fail if evaluated in UTC.
		expect(isOfferActiveSchedule(schedule, new Date("2026-09-30T04:00:00Z"))).toBe(true);
	});

	it("supports open-ended start-only / end-only windows", () => {
		expect(isOfferActiveSchedule({ startTime: "20:00" }, pkt("2026-09-30T23:59:00"))).toBe(true);
		expect(isOfferActiveSchedule({ startTime: "20:00" }, pkt("2026-09-30T19:59:00"))).toBe(false);
		expect(isOfferActiveSchedule({ endTime: "06:00" }, pkt("2026-09-30T00:00:00"))).toBe(true);
		expect(isOfferActiveSchedule({ endTime: "06:00" }, pkt("2026-09-30T06:01:00"))).toBe(false);
	});

	it("handles Karachi midnight correctly", () => {
		expect(isOfferActiveSchedule({ startTime: "00:00", endTime: "00:30" }, pkt("2026-10-01T00:00:00"))).toBe(true);
	});
});

describe("isOfferActiveSchedule — windows that wrap past midnight", () => {
	const lateNight = { startTime: "22:00", endTime: "02:00" };

	it("is active in both the evening and after-midnight parts", () => {
		expect(isOfferActiveSchedule(lateNight, pkt("2026-09-30T22:00:00"))).toBe(true);
		expect(isOfferActiveSchedule(lateNight, pkt("2026-09-30T23:59:00"))).toBe(true);
		expect(isOfferActiveSchedule(lateNight, pkt("2026-10-01T00:00:00"))).toBe(true);
		expect(isOfferActiveSchedule(lateNight, pkt("2026-10-01T02:00:00"))).toBe(true);
	});

	it("is inactive in the daytime gap", () => {
		expect(isOfferActiveSchedule(lateNight, pkt("2026-10-01T02:01:00"))).toBe(false);
		expect(isOfferActiveSchedule(lateNight, pkt("2026-09-30T12:00:00"))).toBe(false);
		expect(isOfferActiveSchedule(lateNight, pkt("2026-09-30T21:59:00"))).toBe(false);
	});

	it("credits the after-midnight part to the day the window started", () => {
		const wednesdayNights = { ...lateNight, daysOfWeek: [WEDNESDAY] };
		expect(isOfferActiveSchedule(wednesdayNights, pkt("2026-09-30T23:00:00"))).toBe(true);
		expect(isOfferActiveSchedule(wednesdayNights, pkt("2026-10-01T01:00:00"))).toBe(true);
		// Thursday 23:00 starts a Thursday window — not Wednesday's.
		expect(isOfferActiveSchedule(wednesdayNights, pkt("2026-10-01T23:00:00"))).toBe(false);
		// Wednesday 01:00 belongs to Tuesday's window.
		expect(isOfferActiveSchedule(wednesdayNights, pkt("2026-09-30T01:00:00"))).toBe(false);
	});

	it("wraps Saturday night into Sunday morning", () => {
		// 2026-10-03 is a Saturday (6).
		expect(isOfferActiveSchedule({ ...lateNight, daysOfWeek: [6] }, pkt("2026-10-04T01:00:00"))).toBe(true);
	});
});

describe("isOfferEligible", () => {
	it("needs both an active schedule and remaining usage", () => {
		expect(isOfferEligible({ schedule: {} })).toBe(true);
		expect(isOfferEligible({ schedule: {}, usageLimit: 1, usageCount: 1 })).toBe(false);
		expect(isOfferEligible({ schedule: { endDate: new Date("2000-01-01") } })).toBe(false);
	});
});
