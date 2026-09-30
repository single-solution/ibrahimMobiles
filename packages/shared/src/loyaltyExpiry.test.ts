import { describe, expect, it } from "vitest";

import { addLoyaltyMonths, computeLoyaltyExpiry, loyaltyTransactionDelta, upcomingLoyaltyExpiry, type LoyaltyLedgerEntry } from "./loyaltyExpiry";

const at = (iso: string) => new Date(iso);
const tx = (kind: string, amount: number, occurredAt: string): LoyaltyLedgerEntry => ({ kind, amount, occurredAt: at(occurredAt) });
const balanceOf = (transactions: LoyaltyLedgerEntry[]) => transactions.reduce((sum, entry) => sum + loyaltyTransactionDelta(entry), 0);

describe("loyaltyTransactionDelta", () => {
	it("treats earn/bonus as credits and redeem/expire as debits regardless of stored sign", () => {
		expect(loyaltyTransactionDelta({ kind: "earn", amount: 50 })).toBe(50);
		expect(loyaltyTransactionDelta({ kind: "bonus", amount: -20 })).toBe(20);
		expect(loyaltyTransactionDelta({ kind: "redeem", amount: 30 })).toBe(-30);
		expect(loyaltyTransactionDelta({ kind: "redeem", amount: -30 })).toBe(-30);
		expect(loyaltyTransactionDelta({ kind: "expire", amount: 10 })).toBe(-10);
	});

	it("keeps adjust signed", () => {
		expect(loyaltyTransactionDelta({ kind: "adjust", amount: 15 })).toBe(15);
		expect(loyaltyTransactionDelta({ kind: "adjust", amount: -15 })).toBe(-15);
	});
});

describe("addLoyaltyMonths", () => {
	it("clamps to the last day of shorter months", () => {
		expect(addLoyaltyMonths(at("2026-01-31T10:00:00Z"), 1).toISOString()).toBe("2026-02-28T10:00:00.000Z");
		expect(addLoyaltyMonths(at("2027-11-15T00:00:00Z"), 3).toISOString()).toBe("2028-02-15T00:00:00.000Z");
		expect(addLoyaltyMonths(at("2026-03-31T00:00:00Z"), -1).toISOString()).toBe("2026-02-28T00:00:00.000Z");
	});
});

describe("computeLoyaltyExpiry", () => {
	const now = at("2026-09-30T12:00:00Z");

	it("expires lots older than the window", () => {
		const ledger = [tx("earn", 100, "2026-01-10T00:00:00Z"), tx("earn", 40, "2026-08-01T00:00:00Z")];
		const result = computeLoyaltyExpiry(ledger, 6, now, balanceOf(ledger));
		expect(result.expiredPoints).toBe(100);
		expect(result.newestExpiredCreditAt?.toISOString()).toBe("2026-01-10T00:00:00.000Z");
		// The scan cutoff must include every expired credit.
		expect(result.cutoff.getTime()).toBeGreaterThanOrEqual(at("2026-01-10T00:00:00Z").getTime());
	});

	it("expires exactly at the boundary", () => {
		const ledger = [tx("earn", 25, "2026-03-30T12:00:00Z")];
		expect(computeLoyaltyExpiry(ledger, 6, now, 25).expiredPoints).toBe(25);
		expect(computeLoyaltyExpiry(ledger, 6, at("2026-09-30T11:59:59Z"), 25).expiredPoints).toBe(0);
	});

	it("lets redemptions consume the oldest lot first", () => {
		const ledger = [tx("earn", 100, "2026-01-10T00:00:00Z"), tx("earn", 50, "2026-02-10T00:00:00Z"), tx("redeem", 70, "2026-05-01T00:00:00Z")];
		// 30 left from Jan + 50 from Feb, both older than 6 months.
		expect(computeLoyaltyExpiry(ledger, 6, now, balanceOf(ledger)).expiredPoints).toBe(80);
		// With 8 months only the Jan lot (30 left) has expired.
		expect(computeLoyaltyExpiry(ledger, 8, now, balanceOf(ledger)).expiredPoints).toBe(30);
	});

	it("handles redeem stored with a positive or negative amount identically", () => {
		const positive = [tx("earn", 100, "2026-01-10T00:00:00Z"), tx("redeem", 60, "2026-02-01T00:00:00Z")];
		const negative = [tx("earn", 100, "2026-01-10T00:00:00Z"), tx("redeem", -60, "2026-02-01T00:00:00Z")];
		expect(computeLoyaltyExpiry(positive, 6, now, 40).expiredPoints).toBe(40);
		expect(computeLoyaltyExpiry(negative, 6, now, 40).expiredPoints).toBe(40);
	});

	it("treats a negative adjust as a debit and a positive adjust as a fresh lot", () => {
		const ledger = [tx("earn", 100, "2026-01-10T00:00:00Z"), tx("adjust", -30, "2026-02-01T00:00:00Z"), tx("adjust", 20, "2026-09-01T00:00:00Z")];
		expect(computeLoyaltyExpiry(ledger, 6, now, balanceOf(ledger)).expiredPoints).toBe(70);
	});

	it("is idempotent once the expire entry is written", () => {
		const ledger = [
			tx("earn", 100, "2026-01-10T00:00:00Z"),
			tx("earn", 50, "2026-02-10T00:00:00Z"),
			tx("redeem", 70, "2026-05-01T00:00:00Z"),
			tx("earn", 40, "2026-08-01T00:00:00Z"),
		];
		const first = computeLoyaltyExpiry(ledger, 6, now, balanceOf(ledger));
		expect(first.expiredPoints).toBe(80);
		const after = [...ledger, tx("expire", first.expiredPoints, now.toISOString())];
		expect(balanceOf(after)).toBe(40);
		expect(computeLoyaltyExpiry(after, 6, now, balanceOf(after)).expiredPoints).toBe(0);
		// Still zero the next day — the remaining lot is only two months old.
		expect(computeLoyaltyExpiry(after, 6, at("2026-10-01T12:00:00Z"), balanceOf(after)).expiredPoints).toBe(0);
		// …until the August lot ages out.
		expect(computeLoyaltyExpiry(after, 6, at("2027-02-01T00:00:00Z"), balanceOf(after)).expiredPoints).toBe(40);
	});

	it("stays idempotent when a run was capped by the balance", () => {
		const ledger = [tx("earn", 100, "2026-01-10T00:00:00Z")];
		const first = computeLoyaltyExpiry(ledger, 6, now, 60);
		expect(first.expiredPoints).toBe(60);
		const after = [...ledger, tx("expire", 60, now.toISOString())];
		expect(computeLoyaltyExpiry(after, 6, now, 0).expiredPoints).toBe(0);
	});

	it("caps at the current balance", () => {
		const ledger = [tx("earn", 500, "2026-01-10T00:00:00Z")];
		expect(computeLoyaltyExpiry(ledger, 6, now, 120).expiredPoints).toBe(120);
		expect(computeLoyaltyExpiry(ledger, 6, now, 0).expiredPoints).toBe(0);
	});

	it("never expires when months is 0 or negative", () => {
		const ledger = [tx("earn", 100, "2020-01-10T00:00:00Z")];
		expect(computeLoyaltyExpiry(ledger, 0, now, 100).expiredPoints).toBe(0);
		expect(computeLoyaltyExpiry(ledger, -3, now, 100).expiredPoints).toBe(0);
	});

	it("does not let an orphan debit (no earlier credits) consume later lots' expiry", () => {
		const ledger = [tx("redeem", 30, "2025-12-01T00:00:00Z"), tx("earn", 100, "2026-01-10T00:00:00Z")];
		expect(computeLoyaltyExpiry(ledger, 6, now, 70).expiredPoints).toBe(70);
	});

	it("orders unsorted input chronologically", () => {
		const ledger = [tx("redeem", 70, "2026-05-01T00:00:00Z"), tx("earn", 50, "2026-02-10T00:00:00Z"), tx("earn", 100, "2026-01-10T00:00:00Z")];
		expect(computeLoyaltyExpiry(ledger, 8, now, 80).expiredPoints).toBe(30);
	});
});

describe("upcomingLoyaltyExpiry", () => {
	const now = at("2026-09-30T12:00:00Z");

	it("returns the next lot to expire", () => {
		const ledger = [tx("earn", 100, "2026-04-15T08:00:00Z"), tx("earn", 40, "2026-08-01T00:00:00Z")];
		const upcoming = upcomingLoyaltyExpiry(ledger, 6, now, balanceOf(ledger));
		expect(upcoming).toEqual({ points: 100, expiresAt: at("2026-10-15T08:00:00Z") });
	});

	it("sums lots expiring on the same store day", () => {
		const ledger = [tx("earn", 10, "2026-04-15T08:00:00Z"), tx("earn", 15, "2026-04-15T10:00:00Z"), tx("earn", 40, "2026-05-20T00:00:00Z")];
		expect(upcomingLoyaltyExpiry(ledger, 6, now, balanceOf(ledger))).toEqual({ points: 25, expiresAt: at("2026-10-15T08:00:00Z") });
	});

	it("accounts for redemptions, excludes already-expired lots and caps at the balance", () => {
		const ledger = [
			tx("earn", 100, "2026-01-10T00:00:00Z"),
			tx("earn", 50, "2026-04-15T00:00:00Z"),
			tx("redeem", 120, "2026-05-01T00:00:00Z"),
			tx("earn", 40, "2026-06-01T00:00:00Z"),
		];
		// Jan lot fully spent, Apr lot has 30 left and expires 15 Oct.
		expect(upcomingLoyaltyExpiry(ledger, 6, now, balanceOf(ledger))).toEqual({ points: 30, expiresAt: at("2026-10-15T00:00:00Z") });
		expect(upcomingLoyaltyExpiry(ledger, 6, now, 10)).toEqual({ points: 10, expiresAt: at("2026-10-15T00:00:00Z") });
		// Already-expired but not yet debited points don't count as "upcoming".
		const stale = [tx("earn", 100, "2026-01-10T00:00:00Z"), tx("earn", 20, "2026-05-01T00:00:00Z")];
		expect(upcomingLoyaltyExpiry(stale, 6, now, 120)).toEqual({ points: 20, expiresAt: at("2026-11-01T00:00:00Z") });
	});

	it("returns null when expiry is off or nothing remains", () => {
		const ledger = [tx("earn", 100, "2026-04-15T00:00:00Z")];
		expect(upcomingLoyaltyExpiry(ledger, 0, now, 100)).toBeNull();
		expect(upcomingLoyaltyExpiry([...ledger, tx("redeem", 100, "2026-05-01T00:00:00Z")], 6, now, 0)).toBeNull();
		expect(upcomingLoyaltyExpiry([], 6, now, 0)).toBeNull();
	});
});
