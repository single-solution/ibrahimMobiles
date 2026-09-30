import { describe, expect, it } from "vitest";

import {
	buildCustomerOrderMessage,
	buildTrackingDetails,
	customerFirstName,
	DEFAULT_CUSTOMER_ORDER_MESSAGES,
	findUnknownPlaceholders,
	renderMessageTemplate,
	resolveCustomerMessageTemplate,
	resolveCustomerOrderMessageKind,
} from "./customerMessages";
import { STORE_SETTING_DEFAULTS } from "./storeSettings";

describe("renderMessageTemplate", () => {
	it("fills placeholders and tidies empty values", () => {
		expect(renderMessageTemplate("Hi {{customerName}}, order {{ orderNumber }}.  {{reason}}\n\n\n\nBye", { customerName: "Ali", orderNumber: "A1" })).toBe(
			"Hi Ali, order A1.\n\nBye",
		);
	});

	it("drops unknown placeholders", () => {
		expect(renderMessageTemplate("{{nope}}Hello", {})).toBe("Hello");
	});
});

describe("templates", () => {
	it("falls back to defaults for blank overrides", () => {
		expect(resolveCustomerMessageTemplate("placed", "   ")).toBe(DEFAULT_CUSTOMER_ORDER_MESSAGES.placed);
		expect(resolveCustomerMessageTemplate("placed", "Custom")).toBe("Custom");
	});

	it("reports unknown placeholders", () => {
		expect(findUnknownPlaceholders("{{orderNumber}} {{trackingNo}} {{brand}}")).toEqual(["trackingNo"]);
		for (const template of Object.values(DEFAULT_CUSTOMER_ORDER_MESSAGES)) {
			expect(findUnknownPlaceholders(template)).toEqual([]);
		}
	});

	it("uses the settings brand name", () => {
		const text = buildCustomerOrderMessage("delivered", { orderNumber: "X-1", customerName: "Sara" }, { ...STORE_SETTING_DEFAULTS, siteName: "Acme Phones" });
		expect(text).toContain("Acme Phones");
		expect(text).toContain("X-1");
	});

	it("includes the review link in the delivered message", () => {
		const text = buildCustomerOrderMessage("delivered", { orderNumber: "X-1", reviewUrl: "https://shop.example/account/orders/X-1#reviews" }, STORE_SETTING_DEFAULTS);
		expect(text).toContain("https://shop.example/account/orders/X-1#reviews");
	});

	it("drops a label line whose placeholders are all empty", () => {
		const text = buildCustomerOrderMessage("delivered", { orderNumber: "X-1", reviewUrl: "" }, STORE_SETTING_DEFAULTS);
		expect(text).not.toMatch(/review:/i);
		expect(text).toContain("Need help?");
	});

	it("renders dispatched messages without tracking gracefully", () => {
		const text = buildCustomerOrderMessage("dispatched", { orderNumber: "X-1", trackingDetails: "", orderLink: "https://shop.example/account/orders/X-1" }, STORE_SETTING_DEFAULTS);
		expect(text).not.toMatch(/\n\n\n/);
		expect(text).toContain("https://shop.example/account/orders/X-1");
	});
});

describe("helpers", () => {
	it("builds tracking lines", () => {
		expect(buildTrackingDetails({ courier: "TCS", trackingNumber: "123" })).toBe("Courier: TCS\nTracking #: 123");
		expect(buildTrackingDetails({})).toBe("");
	});

	it("extracts a first name", () => {
		expect(customerFirstName("Ali Khan")).toBe("Ali");
		expect(customerFirstName("Customer")).toBe("");
		expect(customerFirstName(undefined)).toBe("");
	});
});

describe("resolveCustomerOrderMessageKind", () => {
	it("maps events and statuses to message kinds", () => {
		expect(resolveCustomerOrderMessageKind({ event: "placed", nextStatus: "confirmed", packedEnabled: false })).toBe("placed");
		expect(resolveCustomerOrderMessageKind({ event: "status_changed", previousStatus: "pending-payment", nextStatus: "confirmed", packedEnabled: false })).toBe("confirmed");
		expect(resolveCustomerOrderMessageKind({ event: "status_changed", nextStatus: "dispatched", packedEnabled: false })).toBe("dispatched");
		expect(resolveCustomerOrderMessageKind({ event: "cancelled", nextStatus: "cancelled", packedEnabled: false })).toBe("cancelled");
		expect(resolveCustomerOrderMessageKind({ event: "status_changed", nextStatus: "refunded", packedEnabled: false })).toBe("refunded");
	});

	it("keeps packed opt-in and ignores returned / proof events", () => {
		expect(resolveCustomerOrderMessageKind({ event: "status_changed", nextStatus: "packed", packedEnabled: false })).toBeNull();
		expect(resolveCustomerOrderMessageKind({ event: "status_changed", nextStatus: "packed", packedEnabled: true })).toBe("packed");
		expect(resolveCustomerOrderMessageKind({ event: "status_changed", nextStatus: "returned", packedEnabled: true })).toBeNull();
		expect(resolveCustomerOrderMessageKind({ event: "payment_proof", nextStatus: "pending-payment", packedEnabled: true })).toBeNull();
		expect(resolveCustomerOrderMessageKind({ event: "status_changed", previousStatus: "confirmed", nextStatus: "confirmed", packedEnabled: true })).toBeNull();
	});
});
