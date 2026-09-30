import { describe, expect, it } from "vitest";

import { buildHealthDigest, storeDayKey, type HealthDigestData } from "./opsHealth";

const NOW = new Date("2026-09-30T06:00:00Z");
const HOUR = 3_600_000;

function data(overrides: Partial<HealthDigestData> = {}): HealthDigestData {
	return {
		generatedAt: NOW,
		stuckConfirmed: { count: 0, examples: [] },
		awaitingPayment: { count: 0, overdue: 0 },
		awaitingConfirmation: { count: 0, overdue: 0 },
		lowStock: { threshold: 2, count: 0, examples: [] },
		notifications: { available: true, failed: 0, pendingOverdue: 0 },
		otp: { sent: 40, failed: 1 },
		cronJobs: [{ job: "expire-orders", lastSuccessAt: new Date(NOW.getTime() - HOUR), lastRunAt: new Date(NOW.getTime() - HOUR), lastRunOk: true }],
		...overrides,
	};
}

describe("buildHealthDigest", () => {
	it("is all clear when nothing is wrong", () => {
		const digest = buildHealthDigest(data(), "Shop");
		expect(digest.alerts).toEqual([]);
		expect(digest.subject).toBe("Shop health: all clear");
		expect(digest.text).toContain("✓ expire-orders: 1h ago");
	});

	it("flags stuck orders, low stock, failed notifications, OTP failures and stale crons", () => {
		const digest = buildHealthDigest(
			data({
				stuckConfirmed: { count: 2, examples: ["IM-2026-00001", "IM-2026-00002"] },
				awaitingPayment: { count: 3, overdue: 1 },
				lowStock: { threshold: 2, count: 1, examples: ["Pixel 8 (a) ×1"] },
				notifications: { available: true, failed: 2, pendingOverdue: 0 },
				otp: { sent: 6, failed: 4 },
				cronJobs: [
					{ job: "expire-orders", lastSuccessAt: new Date(NOW.getTime() - 27 * HOUR), lastRunAt: new Date(NOW.getTime() - HOUR), lastRunOk: false, lastError: "boom" },
					{ job: "seo-reconcile", lastSuccessAt: null, lastRunAt: null, lastRunOk: null },
				],
			}),
			"Shop",
		);
		expect(digest.alerts).toHaveLength(7);
		expect(digest.subject).toBe("Shop health: 7 item(s) need attention");
		expect(digest.text).toContain("IM-2026-00001, IM-2026-00002");
		expect(digest.text).toContain("OTP delivery failing: 4 of 10 sends (40%)");
		expect(digest.text).toContain("⚠ expire-orders: 27h ago — last run failed: boom");
		expect(digest.text).toContain("⚠ seo-reconcile: never");
	});

	it("ignores a low OTP failure volume", () => {
		expect(buildHealthDigest(data({ otp: { sent: 1, failed: 2 } })).alerts).toEqual([]);
	});
});

describe("storeDayKey", () => {
	it("uses the store time zone", () => {
		expect(storeDayKey(new Date("2026-09-30T20:30:00Z"), "Asia/Karachi")).toBe("2026-10-01");
		expect(storeDayKey(new Date("2026-09-30T20:30:00Z"), "UTC")).toBe("2026-09-30");
	});
});
