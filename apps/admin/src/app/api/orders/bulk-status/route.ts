/**
 * POST /api/orders/bulk-status — move many orders to one status.
 *
 * Body: `{ ids: string[] (≤ 100), status: "confirmed" | "packed" | "dispatched" | "delivered" | "cancelled", note?: string }`.
 *
 * Each order is validated with the same rules as the single-order screen
 * (`checkBulkStatusChange`), claimed atomically with
 * `claimOrderStatusTransition` (so a concurrent edit wins cleanly), and then
 * run through `applyOrderTransition` — stock, offer usage and loyalty side
 * effects happen exactly as for a single update — followed by the order
 * notifications and an activity-log entry. Orders are processed one at a
 * time; one failure never stops the rest. The response lists every order
 * with its outcome so the UI can show per-order failures.
 */
import { after } from "next/server";

import { applyOrderTransition, claimOrderStatusTransition, connectDB, dispatchStockAlertsForReleasedStock, fireOrderEventNotifications, Order, type StockLine } from "@store/db";
import { badRequest, FIELD_LIMITS, isValidId, logger, ok, parseBody } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { checkBulkStatusChange, isBulkStatusTarget, readBulkOrderIds, BULK_ORDER_LIMIT, BULK_STATUS_TARGETS } from "@/lib/orders/bulkStatus";
import { linesMissingSerials, loadSerialRequiredItemIds } from "@/lib/orders/serialRequirements";
import { hasPermission } from "@/lib/permissions";
import { recordActivity } from "@/lib/services/activityLog";

export const runtime = "nodejs";
export const maxDuration = 60;

interface BulkStatusBody {
	ids?: unknown;
	status?: unknown;
	note?: unknown;
}

export interface BulkStatusResultRow {
	id: string;
	orderNumber?: string;
	outcome: "updated" | "skipped" | "failed";
	message?: string;
	status?: string;
}

export async function POST(request: Request) {
	const { actor, response } = await requireSession("order_update");
	if (response) {
		return response;
	}

	const body = await parseBody<BulkStatusBody>(request);
	if (body instanceof Response) {
		return body;
	}
	const target = body.status;
	if (!isBulkStatusTarget(target)) {
		return badRequest(`Status must be one of: ${BULK_STATUS_TARGETS.join(", ")}.`);
	}
	const ids = readBulkOrderIds(body.ids, isValidId);
	if (!ids) {
		return badRequest(`Select between 1 and ${BULK_ORDER_LIMIT} orders.`);
	}
	const note = typeof body.note === "string" ? body.note.trim().slice(0, FIELD_LIMITS.operatorNote) : "";
	const canCancel = hasPermission(actor, "order_cancel");

	await connectDB();
	const docs = await Order.find({ _id: { $in: ids } });
	const byId = new Map(docs.map((doc) => [String(doc._id), doc]));

	const results: BulkStatusResultRow[] = [];
	let anyStockMoved = false;
	const releasedStock: StockLine[] = [];

	for (const id of ids) {
		const order = byId.get(id);
		if (!order) {
			results.push({ id, outcome: "failed", message: "Order not found." });
			continue;
		}
		const previousStatus = order.status;
		try {
			const missingSerialLines = target === "dispatched" ? linesMissingSerials(order.items, await loadSerialRequiredItemIds(order.items)) : [];
			const check = checkBulkStatusChange({ status: previousStatus, dispatchVideoUrl: order.dispatchVideoUrl, missingSerialLines }, target, { canCancel });
			if (check.outcome !== "apply") {
				results.push({ id, orderNumber: order.orderNumber, outcome: check.outcome === "skip" ? "skipped" : "failed", message: check.reason, status: previousStatus });
				continue;
			}

			const claimed = await claimOrderStatusTransition({
				orderId: order._id,
				fromStatuses: [previousStatus],
				toStatus: target,
				timelineNote: note || "Bulk status update",
			});
			if (!claimed) {
				results.push({ id, orderNumber: order.orderNumber, outcome: "failed", message: "Changed by someone else — refresh and retry.", status: previousStatus });
				continue;
			}

			const transition = await applyOrderTransition({ order: claimed, previousStatus, nextStatus: target, actor });
			releasedStock.push(...transition.releasedStock);
			anyStockMoved = true;
			const notifyEvent = target === "cancelled" ? "cancelled" : "status_changed";
			after(() => fireOrderEventNotifications({ event: notifyEvent, order: claimed, previousStatus, nextStatus: target }).catch(() => undefined));
			await recordActivity({
				actor,
				action: "status_changed",
				resourceType: "order",
				resourceId: id,
				resourceLabel: claimed.orderNumber,
				detail: `Status → ${previousStatus} to ${target} (bulk)`,
			});
			results.push({ id, orderNumber: claimed.orderNumber, outcome: "updated", status: target });
		} catch (error) {
			logger.error({ error, orderId: id, target }, "bulk-status: order update failed");
			results.push({ id, orderNumber: order.orderNumber, outcome: "failed", message: "Unexpected error — try this order on its own.", status: previousStatus });
		}
	}

	if (anyStockMoved) {
		// Status changes flip dashboard KPIs and may reserve/release stock.
		bustAdminCaches([STOREFRONT_TAGS.catalog]);
	}
	if (releasedStock.length > 0) {
		// One back-in-stock pass per product, however many orders released it.
		after(() => dispatchStockAlertsForReleasedStock(releasedStock));
	}

	return ok({
		status: target,
		updated: results.filter((row) => row.outcome === "updated").length,
		skipped: results.filter((row) => row.outcome === "skipped").length,
		failed: results.filter((row) => row.outcome === "failed").length,
		results,
	});
}
