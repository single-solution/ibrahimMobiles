import { describe, expect, it } from "vitest";

import { buildSuccessSteps, buildSuccessSubtitle } from "./successSteps";

const BASE = {
	payment: "cod",
	status: "confirmed",
	isWhatsAppUpdatesActive: true,
	orderPrepSlaText: "Within 2 hours",
	courierDeliverySlaText: "2–4 working days",
	pickupReadySlaText: "Same day",
};

describe("buildSuccessSteps", () => {
	it("describes courier delivery with the delivery SLA", () => {
		const steps = buildSuccessSteps({ ...BASE, delivery: "courier" });
		expect(steps.map((step) => step.when)).toEqual(["Within 2 hours", "Before dispatch", "2–4 working days"]);
		expect(steps[2]?.text).toMatch(/door-to-door/);
	});

	it("never promises a courier for pickup orders", () => {
		const steps = buildSuccessSteps({ ...BASE, delivery: "pickup", storeAddress: "Hall Road" });
		expect(steps).toHaveLength(2);
		expect(steps.some((step) => /courier|door/.test(step.text))).toBe(false);
		expect(steps[1]?.text).toContain("Hall Road");
		expect(steps[1]?.when).toBe("Same day");
	});

	it("asks bank-transfer customers for the screenshot and drops WhatsApp promises when inactive", () => {
		const steps = buildSuccessSteps({ ...BASE, delivery: "courier", payment: "bank-transfer", status: "pending-payment", isWhatsAppUpdatesActive: false });
		expect(steps[0]?.text).toMatch(/screenshot/);
		expect(steps.some((step) => /we WhatsApp you/.test(step.text))).toBe(false);
	});

	it("mentions the COD confirmation call", () => {
		expect(buildSuccessSteps({ ...BASE, delivery: "courier", status: "awaiting-confirmation" })[0]?.text).toMatch(/confirm/);
	});
});

describe("buildSuccessSubtitle", () => {
	it("only promises WhatsApp updates when they are live", () => {
		expect(buildSuccessSubtitle(true)).toMatch(/WhatsApp/);
		expect(buildSuccessSubtitle(false)).not.toMatch(/WhatsApp/);
	});
});
