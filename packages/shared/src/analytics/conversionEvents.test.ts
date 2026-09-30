import { describe, expect, it } from "vitest";

import { buildConversionPayloads, buildFirstPartyConversion, conversionValue, pendingPurchaseKey, purchaseGuardKey } from "./conversionEvents";

const item = { variantId: "v1", productId: "p1", name: "Phone X", brand: "Acme", unitPrice: 1000, quantity: 2 };

describe("conversionValue", () => {
	it("sums line totals unless an explicit value is given", () => {
		expect(conversionValue({ name: "add_to_cart", items: [item] })).toBe(2000);
		expect(conversionValue({ name: "purchase", items: [item], value: 1800 })).toBe(1800);
		expect(conversionValue({ name: "search" })).toBe(0);
	});
});

describe("buildConversionPayloads", () => {
	it("maps purchase to GA4 purchase / Meta Purchase / TikTok CompletePayment with variant ids", () => {
		const payloads = buildConversionPayloads({ name: "purchase", items: [item], value: 1800, orderNumber: "IM-1", currency: "pkr" });
		expect(payloads.ga4.event).toBe("purchase");
		expect(payloads.ga4.params).toMatchObject({ currency: "PKR", value: 1800, transaction_id: "IM-1" });
		expect((payloads.ga4.params.items as Array<Record<string, unknown>>)[0]).toMatchObject({ item_id: "v1", item_brand: "Acme", quantity: 2, price: 1000 });
		expect(payloads.meta.event).toBe("Purchase");
		expect(payloads.meta.params).toMatchObject({ content_ids: ["v1"], content_type: "product", value: 1800, currency: "PKR", num_items: 2, order_id: "IM-1" });
		expect(payloads.tiktok.event).toBe("CompletePayment");
		expect((payloads.tiktok.params.contents as Array<Record<string, unknown>>)[0]).toMatchObject({ content_id: "v1", quantity: 2 });
	});

	it("maps search and contact without commerce fields", () => {
		const search = buildConversionPayloads({ name: "search", searchQuery: "  iphone 13  " });
		expect(search.ga4).toEqual({ event: "search", params: { search_term: "iphone 13" } });
		expect(search.meta.params).toEqual({ search_string: "iphone 13" });
		expect(search.tiktok.params).toEqual({ query: "iphone 13" });
		const contact = buildConversionPayloads({ name: "contact", channel: "whatsapp" });
		expect(contact.ga4.event).toBe("generate_lead");
		expect(contact.meta.event).toBe("Contact");
	});
});

describe("buildFirstPartyConversion", () => {
	it("keeps telemetry bounded and free of names", () => {
		const out = buildFirstPartyConversion({ name: "add_to_cart", items: [item] });
		expect(out.eventName).toBe("conversion:add_to_cart");
		expect(out.eventData).toEqual({ value: 2000, items: 2, productId: "p1", variantId: "v1" });
		expect(JSON.stringify(out)).not.toContain("Phone X");
	});
});

describe("session keys", () => {
	it("are per order", () => {
		expect(purchaseGuardKey("A")).not.toBe(purchaseGuardKey("B"));
		expect(pendingPurchaseKey("A")).not.toBe(purchaseGuardKey("A"));
	});
});
