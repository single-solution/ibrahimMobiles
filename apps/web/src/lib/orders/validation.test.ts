import { describe, expect, it } from "vitest";

import {
	buildVariantSummary,
	DEFAULT_CUSTOMER_CITY,
	humaniseSlug,
	isDeliveryMethod,
	isPaymentMethod,
	MAX_IDEMPOTENCY_KEY_CHARS,
	MAX_LINES_PER_ORDER,
	mergeCheckoutAddress,
	parseAddress,
	parseIdempotencyKey,
	parseOrderLines,
	parseRedeemPoints,
	resolveCustomerCity,
} from "./validation";

const P1 = "64b000000000000000000001";
const P2 = "64b000000000000000000002";
const V1 = "64b0000000000000000000a1";
const V2 = "64b0000000000000000000a2";
const OFFER = "64b0000000000000000000f1";

const line = (overrides: Record<string, unknown> = {}) => ({ productId: P1, variantId: V1, quantity: 1, gradeSlug: "a", ...overrides });

describe("method guards", () => {
	it("accepts only pickup/courier and bank-transfer/cod", () => {
		expect(isDeliveryMethod("courier")).toBe(true);
		expect(isDeliveryMethod("drone")).toBe(false);
		expect(isPaymentMethod("cod")).toBe(true);
		expect(isPaymentMethod("bank-transfer")).toBe(true);
		expect(isPaymentMethod("card")).toBe(false);
		expect(isPaymentMethod(undefined)).toBe(false);
	});
});

describe("parseIdempotencyKey", () => {
	it("trims, caps and rejects blanks", () => {
		expect(parseIdempotencyKey("  key-1 ")).toBe("key-1");
		expect(parseIdempotencyKey("x".repeat(200))).toHaveLength(MAX_IDEMPOTENCY_KEY_CHARS);
		expect(parseIdempotencyKey("   ")).toBeUndefined();
		expect(parseIdempotencyKey(123)).toBeUndefined();
	});
});

describe("parseOrderLines", () => {
	it("rejects empty, non-array and oversized carts", () => {
		expect(parseOrderLines([])).toEqual({ error: "Cart cannot be empty." });
		expect(parseOrderLines("nope")).toEqual({ error: "Cart cannot be empty." });
		expect(parseOrderLines(Array.from({ length: MAX_LINES_PER_ORDER + 1 }, () => line()))).toEqual({
			error: `Cart cannot contain more than ${MAX_LINES_PER_ORDER} lines.`,
		});
	});

	it("validates ids and quantity", () => {
		expect(parseOrderLines([line({ productId: "bad" })])).toEqual({ error: "Each item must include a valid productId." });
		expect(parseOrderLines([line({ variantId: undefined })])).toEqual({ error: "Each item must include a valid variantId." });
		expect(parseOrderLines([line({ quantity: 0 })])).toEqual({ error: "Item quantity must be at least 1." });
		expect(parseOrderLines([line({ quantity: "abc" })])).toEqual({ error: "Item quantity must be at least 1." });
		expect(parseOrderLines([null])).toEqual({ error: "Each item must include a valid productId." });
	});

	it("floors quantities and accepts numeric strings", () => {
		const result = parseOrderLines([line({ quantity: "2.9" })]);
		expect("lines" in result && result.lines[0]?.quantity).toBe(2);
	});

	it("merges duplicate product+variant lines and enforces the per-line cap on the sum", () => {
		const merged = parseOrderLines([line({ quantity: 4 }), line({ quantity: 6 }), line({ productId: P2, variantId: V2 })]);
		expect("lines" in merged && merged.lines.map((entry) => entry.quantity)).toEqual([10, 1]);
		expect("productIds" in merged && merged.productIds).toEqual([P1, P2]);
		expect(parseOrderLines([line({ quantity: 6 }), line({ quantity: 5 })])).toEqual({ error: "Quantity per line cannot exceed 10." });
	});

	it("keeps a valid offer lock and ignores invalid ids / dates", () => {
		const result = parseOrderLines([line({ appliedOfferId: OFFER, appliedOfferLockedAt: "2026-09-01T00:00:00Z" })]);
		expect("lines" in result && result.lines[0]).toMatchObject({ appliedOfferId: OFFER, appliedOfferLockedAt: new Date("2026-09-01T00:00:00Z") });
		const junk = parseOrderLines([line({ appliedOfferId: "not-an-id", appliedOfferLockedAt: "garbage" })]);
		expect("lines" in junk && junk.lines[0]?.appliedOfferId).toBeUndefined();
		expect("lines" in junk && junk.lines[0]?.appliedOfferLockedAt).toBeUndefined();
	});

	it("defaults grade and attributes, rejecting array attributes", () => {
		const result = parseOrderLines([{ productId: P1, variantId: V1, quantity: 1, attributes: ["x"] }]);
		expect("lines" in result && result.lines[0]).toMatchObject({ gradeSlug: "", attributes: {} });
	});
});

describe("parseRedeemPoints", () => {
	it("floors positive values, treats missing as 0, rejects negatives and junk", () => {
		expect(parseRedeemPoints(150.9)).toBe(150);
		expect(parseRedeemPoints(undefined)).toBe(0);
		expect(parseRedeemPoints("200")).toBe(200);
		expect(parseRedeemPoints(-1)).toEqual({ error: "Redeemed points must be a positive number." });
		expect(parseRedeemPoints("lots")).toEqual({ error: "Redeemed points must be a positive number." });
	});
});

describe("parseAddress", () => {
	const fallbacks = { fallbackName: "Ali Khan", fallbackPhone: "+923001234567", fallbackCity: DEFAULT_CUSTOMER_CITY };

	it("requires an address, street and city for courier orders", () => {
		expect(parseAddress(undefined, fallbacks)).toEqual({ error: "Delivery address is required for courier orders." });
		expect(parseAddress({ city: "Lahore" }, fallbacks)).toEqual({ error: "Street address is required for courier delivery (at least 2 characters)." });
		expect(parseAddress({ street: "House 1, Street 2" }, fallbacks)).toEqual({ error: "City is required for courier delivery." });
		expect(parseAddress({ street: "House 1", city: "L" }, fallbacks)).toEqual({ error: "City must be at least 2 characters." });
	});

	it("builds the address with recipient / phone fallbacks and optional fields", () => {
		expect(parseAddress({ street: " House 1 ", city: " Lahore ", postalCode: "54000", area: "" }, fallbacks)).toEqual({
			value: {
				recipientName: "Ali Khan",
				phoneNumber: "+923001234567",
				city: "Lahore",
				area: undefined,
				street: "House 1",
				postalCode: "54000",
			},
		});
	});

	it("falls back to the profile city when the client omits it, but never to the placeholder", () => {
		const withProfileCity = parseAddress({ street: "House 1" }, { ...fallbacks, fallbackCity: "Karachi" });
		expect("value" in withProfileCity && withProfileCity.value.city).toBe("Karachi");
		const submittedWins = parseAddress({ street: "House 1", city: "Multan" }, { ...fallbacks, fallbackCity: "Karachi" });
		expect("value" in submittedWins && submittedWins.value.city).toBe("Multan");
	});

	it("uses a valid recipient phone and rejects invalid ones", () => {
		const withPhone = parseAddress({ street: "House 1", city: "Lahore", area: "DHA", phoneNumber: "0321 7654321" }, fallbacks);
		expect("value" in withPhone && withPhone.value.phoneNumber).toBe("0321 7654321");
		expect("value" in withPhone && withPhone.value.area).toBe("DHA");
		expect(parseAddress({ street: "House 1", city: "Lahore", phoneNumber: "12345" }, fallbacks)).toHaveProperty("error");
		const blank = parseAddress({ street: "House 1", city: "Lahore", phoneNumber: "  " }, fallbacks);
		expect("value" in blank && blank.value.phoneNumber).toBe("+923001234567");
	});

	it("rejects over-long optional fields", () => {
		expect(parseAddress({ street: "House 1", city: "Lahore", postalCode: "1".repeat(40) }, fallbacks)).toHaveProperty("error");
	});
});

describe("resolveCustomerCity", () => {
	it("normalizes blanks to the placeholder and caps length", () => {
		expect(resolveCustomerCity(undefined)).toBe(DEFAULT_CUSTOMER_CITY);
		expect(resolveCustomerCity("  ")).toBe(DEFAULT_CUSTOMER_CITY);
		expect(resolveCustomerCity(" Lahore ")).toBe("Lahore");
		expect(resolveCustomerCity("x".repeat(200))).toHaveLength(80);
	});
});

describe("mergeCheckoutAddress", () => {
	const checkout = { recipientName: "Ali", phoneNumber: "+92300", city: "Lahore", street: "House 1" };
	const saved = (label: string, isDefault: boolean) => ({ label, recipientName: "X", phoneNumber: "+92", city: "Karachi", isDefault });

	it("promotes a matching saved address instead of overwriting the default", () => {
		const home = { label: "Home", recipientName: "X", phoneNumber: "+92", city: "lahore", street: "house 1", isDefault: false };
		const result = mergeCheckoutAddress([home, saved("Office", true)], checkout);
		expect(result.map((address) => [address.label, address.isDefault, address.city])).toEqual([
			["Home", true, "Lahore"],
			["Office", false, "Karachi"],
		]);
	});

	it("creates the first address as default", () => {
		expect(mergeCheckoutAddress([], checkout)).toEqual([{ ...checkout, label: "Checkout", isDefault: true }]);
	});

	it("replaces the default address and clears other defaults", () => {
		const result = mergeCheckoutAddress([saved("Home", false), saved("Office", true)], checkout);
		expect(result.map((address) => [address.label, address.isDefault])).toEqual([
			["Home", false],
			["Checkout", true],
		]);
	});

	it("replaces the first address when none is default", () => {
		expect(mergeCheckoutAddress([saved("Home", false), saved("Office", false)], checkout)[0]?.label).toBe("Checkout");
	});
});

describe("variant summary", () => {
	it("joins string attributes and the humanised grade", () => {
		expect(buildVariantSummary({ attributes: { storage: "256GB", colour: "Black", tags: ["x"], empty: " " }, gradeSlug: "like-new" })).toBe("256GB · Black · Like New");
		expect(buildVariantSummary({ attributes: {}, gradeSlug: "" })).toBe("");
	});

	it("humanises slugs", () => {
		expect(humaniseSlug("grade-a-plus")).toBe("Grade A Plus");
		expect(humaniseSlug("")).toBe("");
	});
});
