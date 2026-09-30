import { describe, expect, it } from "vitest";

import { buildStockAlertMessage, isStockAlertToken, shouldSendStockAlert } from "./stockAlerts";

const soldOut = { priceRupees: 100_000, quantity: 0, forceOutOfStock: false };
const inStock = { priceRupees: 100_000, quantity: 2, forceOutOfStock: false };

describe("shouldSendStockAlert", () => {
	it("fires stock alerts only on the out → in transition", () => {
		expect(shouldSendStockAlert({ type: "stock" }, soldOut, inStock)).toBe(true);
		expect(shouldSendStockAlert({ type: "stock" }, inStock, { ...inStock, quantity: 5 })).toBe(false);
		expect(shouldSendStockAlert({ type: "stock" }, soldOut, { ...inStock, forceOutOfStock: true })).toBe(false);
		expect(shouldSendStockAlert({ type: "stock" }, { ...inStock, forceOutOfStock: true }, inStock)).toBe(true);
	});

	it("fires price alerts on a real drop below the reference", () => {
		expect(shouldSendStockAlert({ type: "price", priceAtSubscribeRupees: 100_000 }, inStock, { ...inStock, priceRupees: 95_000 })).toBe(true);
		expect(shouldSendStockAlert({ type: "price", priceAtSubscribeRupees: 100_000 }, inStock, { ...inStock, priceRupees: 105_000 })).toBe(false);
		expect(shouldSendStockAlert({ type: "price", targetPriceRupees: 90_000 }, inStock, { ...inStock, priceRupees: 95_000 })).toBe(false);
		expect(shouldSendStockAlert({ type: "price", targetPriceRupees: 90_000 }, inStock, { ...inStock, priceRupees: 89_000 })).toBe(true);
		expect(shouldSendStockAlert({ type: "price", priceAtSubscribeRupees: 100_000 }, inStock, { ...soldOut, priceRupees: 80_000 })).toBe(false);
	});
});

describe("buildStockAlertMessage", () => {
	it("includes the product link and an unsubscribe link", () => {
		const text = buildStockAlertMessage({
			type: "stock",
			siteName: "Demo",
			productName: "Phone X",
			priceRupees: 1000,
			productUrl: "https://s.example/p",
			unsubscribeUrl: "https://s.example/alerts/unsubscribe/t",
		});
		expect(text).toContain("back in stock");
		expect(text).toContain("https://s.example/p");
		expect(text).toContain("Stop these alerts: https://s.example/alerts/unsubscribe/t");
		expect(text).not.toMatch(/\n\n\n/);
	});
});

describe("isStockAlertToken", () => {
	it("accepts url-safe random tokens only", () => {
		expect(isStockAlertToken("abcdefghijklmnopqrstuvwx")).toBe(true);
		expect(isStockAlertToken("short")).toBe(false);
		expect(isStockAlertToken("../../etc/passwd/aaaaaaaaaaaa")).toBe(false);
	});
});
