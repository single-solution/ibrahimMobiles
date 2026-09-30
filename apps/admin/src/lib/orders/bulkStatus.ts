/**
 * Bulk status change — input parsing plus a thin wrapper over the shared
 * admin rules in `statusChange.ts` (`validateAdminStatusChange`), the same
 * function the single-order `PUT /api/orders/[id]` uses.
 *
 * Bulk targets are limited to the fulfillment steps plus cancel — returns and
 * refunds need a reason / refund record per order, so they stay single-order.
 * Pure (no DB) so it is unit-tested; the route does the claiming.
 */
import { validateAdminStatusChange } from "./statusChange";

export const BULK_STATUS_TARGETS = ["confirmed", "packed", "dispatched", "delivered", "cancelled"] as const;
export type BulkStatusTarget = (typeof BULK_STATUS_TARGETS)[number];

/** Max orders per bulk request — keeps one request well inside the route timeout. */
export const BULK_ORDER_LIMIT = 100;

export function isBulkStatusTarget(value: unknown): value is BulkStatusTarget {
	return typeof value === "string" && (BULK_STATUS_TARGETS as readonly string[]).includes(value);
}

export interface BulkStatusOrderSnapshot {
	status: string;
	dispatchVideoUrl?: string | null;
	/** Product names of lines still missing IMEI / serials (only needed for `dispatched`). */
	missingSerialLines?: readonly string[];
}

export type BulkStatusCheck = { outcome: "apply" } | { outcome: "skip"; reason: string } | { outcome: "reject"; reason: string };

export function checkBulkStatusChange(order: BulkStatusOrderSnapshot, target: BulkStatusTarget, permissions: { canCancel: boolean }): BulkStatusCheck {
	const result = validateAdminStatusChange(order, target, {
		// Bulk never refunds, so the refund permission is irrelevant here.
		permissions: { canCancel: permissions.canCancel, canRefund: false },
		missingSerialLines: order.missingSerialLines,
	});
	switch (result.outcome) {
		case "apply":
			return { outcome: "apply" };
		case "unchanged":
			return { outcome: "skip", reason: result.reason };
		default:
			return { outcome: "reject", reason: result.reason };
	}
}

/** Parse + cap the id list from a request body (dedupes, drops non-strings). */
export function readBulkOrderIds(raw: unknown, isValidId: (id: string) => boolean): string[] | null {
	if (!Array.isArray(raw)) {
		return null;
	}
	const ids = [...new Set(raw.filter((value): value is string => typeof value === "string" && isValidId(value)))];
	if (ids.length === 0 || ids.length > BULK_ORDER_LIMIT) {
		return null;
	}
	return ids;
}
