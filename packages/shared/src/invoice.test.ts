import { describe, expect, it } from "vitest";

import { buildInvoiceViewModel, invoiceWarrantyLabel } from "./invoice";
import { formatPrice } from "./formatters";
import { STORE_SETTING_DEFAULTS } from "./storeSettings";

const SETTINGS = { ...STORE_SETTING_DEFAULTS, siteName: "Acme Phones", supportPhone: "0300 1112223", storeAddressLine1: "Hall Road" };

const ORDER = {
	orderNumber: "ORD-1",
	placedAt: "2026-09-01T10:00:00.000Z",
	createdAt: "2026-09-02T10:00:00.000Z",
	status: "delivered",
	payment: "bank-transfer",
	delivery: "courier",
	customerSnapshot: { name: "Ali", phoneNumber: "03001234567", city: "Lahore" },
	address: { recipientName: "Sara", phoneNumber: "03217654321", street: "House 1", city: "Lahore" },
	items: [
		{ productName: "iPhone 13", variantSummary: "128GB · Like New", unitPriceRupees: 100_000, quantity: 1, warrantyDays: 90, gradeLabel: "Like New", serials: ["490154203237518"] },
		{ productName: "Cable", unitPriceRupees: 1_000, quantity: 2, warrantyDays: 0 },
		{ productName: "Legacy", unitPriceRupees: 500, quantity: 1 },
	],
	totals: { subtotalRupees: 102_500, shippingRupees: 0, discountRupees: 500, paymentSurchargeRupees: 0, totalRupees: 101_900 },
	pointsRedeemed: 100,
};

describe("buildInvoiceViewModel", () => {
	it("uses snapshots for warranty, payment label and placedAt", () => {
		const invoice = buildInvoiceViewModel(ORDER, SETTINGS);
		expect(invoice.placedAt).toBe("2026-09-01T10:00:00.000Z");
		expect(invoice.paymentLabel).toBe("Bank transfer");
		expect(invoice.lines.map((line) => line.warranty)).toEqual(["3 months", "No warranty", "—"]);
		expect(invoice.lines[0]?.serials).toEqual(["490154203237518"]);
		expect(invoice.lines[0]?.detail).toBe("128GB · Like New");
		expect(invoice.billedTo).toMatchObject({ name: "Sara", phone: "03217654321", addressLine: "House 1, Lahore" });
		expect(invoice.store).toMatchObject({ name: "Acme Phones", addressLines: ["Hall Road"], contact: ["0300 1112223"] });
	});

	it("itemises redeemed points and discounts", () => {
		const labels = buildInvoiceViewModel(ORDER, SETTINGS).totals.map((row) => row.label);
		expect(labels).toEqual(["Subtotal", "Delivery", "Discount", "Loyalty Points redeemed (100)", "Total"]);
		expect(buildInvoiceViewModel(ORDER, SETTINGS).totals.at(-1)).toEqual({ label: "Total", value: formatPrice(101_900), isTotal: true });
	});

	it("bills pickup orders to the customer snapshot", () => {
		const invoice = buildInvoiceViewModel({ ...ORDER, delivery: "pickup", address: undefined, payment: "cod" }, SETTINGS);
		expect(invoice.billedTo).toEqual({ heading: "Customer (store pickup)", name: "Ali", phone: "03001234567", addressLine: "Lahore" });
		expect(invoice.paymentLabel).toBe("Cash on delivery");
		expect(invoice.deliveryLabel).toBe("Store pickup");
	});

	it("falls back to createdAt when placedAt is missing", () => {
		expect(buildInvoiceViewModel({ ...ORDER, placedAt: undefined }, SETTINGS).placedAt).toBe("2026-09-02T10:00:00.000Z");
	});
});

describe("invoiceWarrantyLabel", () => {
	it("formats periods", () => {
		expect(invoiceWarrantyLabel(0)).toBe("No warranty");
		expect(invoiceWarrantyLabel(14)).toBe("14 days");
		expect(invoiceWarrantyLabel(undefined)).toBe("—");
	});
});
