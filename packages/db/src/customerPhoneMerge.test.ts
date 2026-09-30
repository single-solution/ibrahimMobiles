import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { mergeCustomerFields, mergeLoyaltyTotals, planCustomerPhoneMerges } from "./customerPhoneMerge";

const id = (hex: string) => new mongoose.Types.ObjectId(hex.padStart(24, "0"));

describe("planCustomerPhoneMerges", () => {
	it("groups by canonical phone, keeps the oldest and merges the rest", () => {
		const plan = planCustomerPhoneMerges([
			{ _id: id("b"), phoneNumber: "0321-4232028", createdAt: new Date("2025-02-01") },
			{ _id: id("a"), phoneNumber: "+923214232028", createdAt: new Date("2025-01-01") },
			{ _id: id("c"), phoneNumber: "92 321 4232028", createdAt: new Date("2025-03-01") },
			{ _id: id("d"), phoneNumber: "+923001112222", createdAt: new Date("2025-01-05") },
			{ _id: id("e"), phoneNumber: "anon-xyz" },
		]);
		expect(plan.groups).toEqual([{ canonicalPhone: "+923214232028", keepId: String(id("a")), mergeIds: [String(id("b")), String(id("c"))], normalizeKeptPhone: false }]);
		expect(plan.unparseable).toEqual([String(id("e"))]);
	});

	it("plans normalisation for a lone non-canonical phone and breaks createdAt ties by _id", () => {
		const same = new Date("2025-01-01");
		const plan = planCustomerPhoneMerges([
			{ _id: id("f2"), phoneNumber: "03001112222", createdAt: same },
			{ _id: id("f1"), phoneNumber: "3001112222", createdAt: same },
			{ _id: id("99"), phoneNumber: "0333 9998888" },
		]);
		expect(plan.groups).toEqual([
			{ canonicalPhone: "+923001112222", keepId: String(id("f1")), mergeIds: [String(id("f2"))], normalizeKeptPhone: true },
			{ canonicalPhone: "+923339998888", keepId: String(id("99")), mergeIds: [], normalizeKeptPhone: true },
		]);
	});
});

describe("mergeLoyaltyTotals", () => {
	it("sums balances and concatenates history oldest first", () => {
		const totals = mergeLoyaltyTotals([
			{ balance: 100, lifetimeEarned: 300, pendingFromShipping: 10, transactions: [{ kind: "earn", amount: 300, occurredAt: new Date("2025-03-01"), reason: "a" }] },
			{ balance: 50, lifetimeEarned: 50, pendingFromShipping: 0, transactions: [{ kind: "bonus", amount: 50, occurredAt: new Date("2025-01-01"), reason: "b" }] },
		]);
		expect(totals.balance).toBe(150);
		expect(totals.lifetimeEarned).toBe(350);
		expect(totals.pendingFromShipping).toBe(10);
		expect(totals.transactions.map((transaction) => transaction.reason)).toEqual(["b", "a"]);
	});
});

describe("mergeCustomerFields", () => {
	it("prefers a real name / city, unions addresses and notes", () => {
		const address = { recipientName: "Ali", phoneNumber: "+923214232028", city: "Lahore", isDefault: true };
		const update = mergeCustomerFields({ name: "Customer 2028", city: "—", addresses: [address], notes: "VIP", isLoyaltyMember: false, seenByAdminIds: [] }, [
			{
				name: "Ali Khan",
				city: "Lahore",
				addresses: [address, { ...address, street: "Mall Road", isDefault: true }],
				notes: "Prefers COD",
				isLoyaltyMember: true,
				seenByAdminIds: [],
			},
		]);
		expect(update.name).toBe("Ali Khan");
		expect(update.city).toBe("Lahore");
		expect(update.addresses).toHaveLength(2);
		expect((update.addresses as Array<{ isDefault: boolean }>)[1]?.isDefault).toBe(false);
		expect(update.notes).toBe("VIP\n\nPrefers COD");
		expect(update.isLoyaltyMember).toBe(true);
	});
});
