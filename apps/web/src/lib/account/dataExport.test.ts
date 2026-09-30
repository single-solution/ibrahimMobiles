import { describe, expect, it } from "vitest";

import { buildCustomerDataExport, type RawCustomerData } from "./dataExport";

const id = (value: string) => ({ toString: () => value });

const raw: RawCustomerData = {
	customer: {
		_id: id("c1"),
		name: "Ayesha Khan",
		phoneNumber: "+923001234567",
		city: "Lahore",
		isLoyaltyMember: true,
		createdAt: new Date("2026-01-01T00:00:00.000Z"),
		addresses: [{ recipientName: "Ayesha", phoneNumber: "+923001234567", city: "Lahore", street: "1 Main", isDefault: true }],
		wishlist: [{ productId: id("p1"), addedAt: new Date("2026-02-01T00:00:00.000Z") }],
		notes: "VIP — staff only",
		seenByAdminIds: ["u1"],
	},
	orders: [
		{
			orderNumber: "IM-1",
			status: "delivered",
			placedAt: new Date("2026-03-01T00:00:00.000Z"),
			delivery: "courier",
			payment: "cod",
			items: [{ productName: "Phone", variantSummary: "Grade A", unitPriceRupees: 1000, quantity: 1 }],
			totals: { subtotalRupees: 1000, shippingRupees: 0, discountRupees: 0, paymentSurchargeRupees: 0, totalRupees: 1000 },
		},
	],
	loyalty: {
		balance: 10,
		lifetimeEarned: 10,
		pendingFromShipping: 0,
		transactions: [{ kind: "earn", amount: 10, occurredAt: new Date("2026-03-02T00:00:00.000Z"), reason: "Order" }],
	},
	inquiries: [{ _id: id("i1"), status: "open", lastMessageAt: new Date("2026-03-03T00:00:00.000Z") }],
	reviews: [{ productId: id("p1"), orderNumber: "IM-1", rating: 5, body: "Great", status: "approved" }],
	stockAlerts: [{ productId: id("p2"), variantId: id("v2"), type: "stock", status: "pending" }],
};

describe("buildCustomerDataExport", () => {
	it("exports every customer-facing category", () => {
		const out = buildCustomerDataExport(raw, new Date("2026-09-30T00:00:00.000Z"));
		expect(out.exportVersion).toBe(1);
		expect(out.generatedAt).toBe("2026-09-30T00:00:00.000Z");
		expect(out.profile).toMatchObject({ id: "c1", name: "Ayesha Khan", joinedAt: "2026-01-01T00:00:00.000Z" });
		expect(out.addresses[0]).toMatchObject({ street: "1 Main", area: null, isDefault: true });
		expect(out.wishlist).toEqual([{ productId: "p1", addedAt: "2026-02-01T00:00:00.000Z" }]);
		expect(out.orders[0]).toMatchObject({ orderNumber: "IM-1", deliveryAddress: null, items: [{ product: "Phone", quantity: 1 }] });
		expect(out.loyalty?.transactions[0]).toMatchObject({ kind: "earn", orderRef: null });
		expect(out.chatThreads[0]).toMatchObject({ id: "i1", startedAt: null });
		expect(out.reviews[0]).toMatchObject({ rating: 5, submittedAt: null });
		expect(out.stockAlerts[0]).toMatchObject({ variantId: "v2", notifiedAt: null });
	});

	it("never leaks staff-only fields", () => {
		const text = JSON.stringify(buildCustomerDataExport(raw));
		expect(text).not.toContain("VIP");
		expect(text).not.toContain("seenByAdminIds");
		expect(text).not.toContain("u1");
	});
});
