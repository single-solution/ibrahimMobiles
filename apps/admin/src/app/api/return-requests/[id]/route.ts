/**
 * One return / warranty claim.
 *
 * GET → claim detail + the linked order's money summary.
 * PUT → `{ action: "note", note }` adds a staff note, or
 *       `{ action: "transition", to, note?, restock?, refund? }` moves the claim
 *       along the shared state machine (`canTransitionReturnRequest`):
 *         - `received` takes `restock: { [itemId]: boolean }` — chosen lines go
 *           back into variant stock exactly once (`applyReturnRestockDecisions`);
 *         - `refunded` takes `refund: { amount, method, reference? }` and records
 *           it on the order's refund ledger (needs `order_refund`) before the
 *           claim moves — so the ledger never shows less than the claim says.
 *       Every transition is appended to the claim's history, logged in the
 *       activity feed, and WhatsApped to the customer after the response.
 */

import { after } from "next/server";

import {
	applyReturnRestockDecisions,
	connectDB,
	dispatchStockAlertsForReleasedStock,
	fireOrderEventNotifications,
	handleMongoError,
	notifyCustomerOfReturnStatus,
	Order,
	recordOrderRefund,
	ReturnRequest,
} from "@store/db";
import {
	badRequest,
	canTransitionReturnRequest,
	conflict,
	forbidden,
	formatPrice,
	isOrderMoneyMethod,
	isReturnRequestStatus,
	isValidId,
	logger,
	notFound,
	ok,
	ORDER_MONEY_REFERENCE_MAX_LENGTH,
	parseBody,
	parseMoneyAmount,
	RETURN_REQUEST_NOTE_MAX_LENGTH,
	RETURN_REQUEST_STATUS_LABELS,
	RETURN_REQUEST_TYPE_LABELS,
	summarizeOrderMoney,
	type ReturnRequestStatus,
} from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, bustAdminOnlyCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { hasPermission } from "@/lib/permissions";
import { recordActivity } from "@/lib/services/activityLog";
import { toReturnRequestResponse, type ReturnRequestLean } from "@/lib/serializers/returnRequest";

interface RouteContext {
	params: Promise<{ id: string }>;
}

const RESOLVED_STATUSES: readonly ReturnRequestStatus[] = ["rejected", "refunded", "replaced", "repaired"];

async function loadDetail(id: string) {
	const doc = await ReturnRequest.findById(id).lean<ReturnRequestLean>();
	if (!doc) {
		return null;
	}
	const order = await Order.findById(doc.orderId).select({ totals: 1, payments: 1, refunds: 1, payment: 1 }).lean();
	return toReturnRequestResponse(doc, {
		orderMoney: order ? summarizeOrderMoney({ totalRupees: order.totals?.totalRupees ?? 0, payments: order.payments, refunds: order.refunds }) : undefined,
		orderPayment: order?.payment,
	});
}

export async function GET(_request: Request, { params }: RouteContext) {
	const { response } = await requireSession("returns_view");
	if (response) {
		return response;
	}
	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}
	await connectDB();
	try {
		const detail = await loadDetail(id);
		return detail ? ok(detail) : notFound("Return request not found");
	} catch (error) {
		return handleMongoError(error);
	}
}

interface UpdateBody {
	action?: unknown;
	to?: unknown;
	note?: unknown;
	restock?: unknown;
	refund?: unknown;
}

export async function PUT(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("returns_update");
	if (response) {
		return response;
	}
	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}
	const body = await parseBody<UpdateBody>(request);
	if (body instanceof Response) {
		return body;
	}
	const note = typeof body.note === "string" ? body.note.trim().slice(0, RETURN_REQUEST_NOTE_MAX_LENGTH) : "";

	await connectDB();
	try {
		const current = await ReturnRequest.findById(id).lean<ReturnRequestLean>();
		if (!current) {
			return notFound("Return request not found");
		}

		if (body.action === "note") {
			if (!note) {
				return badRequest("Write a note first.");
			}
			await ReturnRequest.updateOne({ _id: id }, { $push: { staffNotes: { note, authorUserId: actor.id, authorName: actor.name, createdAt: new Date() } } });
			await recordActivity({ actor, action: "updated", resourceType: "return_request", resourceId: id, resourceLabel: current.orderNumber, detail: "Note added" });
			bustAdminOnlyCaches();
			return ok(await loadDetail(id));
		}

		if (body.action !== "transition") {
			return badRequest('action must be "note" or "transition".');
		}
		if (!isReturnRequestStatus(body.to)) {
			return badRequest("Unknown status.");
		}
		const from = current.status;
		const to = body.to;
		if (!canTransitionReturnRequest(from, to)) {
			return badRequest(`A claim can't move from ${RETURN_REQUEST_STATUS_LABELS[from]} to ${RETURN_REQUEST_STATUS_LABELS[to]}.`);
		}

		const detailParts = [`${RETURN_REQUEST_STATUS_LABELS[from]} → ${RETURN_REQUEST_STATUS_LABELS[to]}`];

		// Refund first (atomically bounded by what the order holds), then move the claim.
		let refundedAmount = 0;
		let orderStatusChanged = false;
		if (to === "refunded") {
			if (!hasPermission(actor, "order_refund")) {
				return forbidden("You do not have permission to refund orders.");
			}
			const refund = (body.refund ?? {}) as { amount?: unknown; method?: unknown; reference?: unknown };
			const amount = parseMoneyAmount(refund.amount);
			if (typeof amount !== "number") {
				return badRequest(`Refund amount: ${amount.error}`);
			}
			if (!isOrderMoneyMethod(refund.method)) {
				return badRequest("Choose how the refund was paid.");
			}
			const typeLabel = RETURN_REQUEST_TYPE_LABELS[current.type] ?? current.type;
			const result = await recordOrderRefund({
				orderId: current.orderId,
				amount,
				method: refund.method,
				reference: typeof refund.reference === "string" ? refund.reference.slice(0, ORDER_MONEY_REFERENCE_MAX_LENGTH) : undefined,
				reason: `${typeLabel} ${toReturnRequestResponse(current).reference}${note ? ` — ${note}` : ""}`,
				returnRequestId: current._id,
				actor: { id: actor.id, name: actor.name },
			});
			if (!result.ok) {
				return result.error === "not-found"
					? notFound("The order for this claim no longer exists.")
					: conflict("Refund is more than the order still holds. Record the payment on the order first, or refund less.");
			}
			refundedAmount = amount;
			orderStatusChanged = result.statusChanged;
			detailParts.push(`Refund ${formatPrice(amount)}`);
			await recordActivity({
				actor,
				action: "refund_recorded",
				resourceType: "order",
				resourceId: String(current.orderId),
				resourceLabel: current.orderNumber,
				detail: `${formatPrice(amount)} · claim ${toReturnRequestResponse(current).reference}${result.statusChanged ? " · order refunded" : ""}`,
			});
			if (result.releasedStock.length > 0) {
				const releasedStock = result.releasedStock;
				after(() => dispatchStockAlertsForReleasedStock(releasedStock));
			}
			if (result.statusChanged) {
				const refundedOrder = result.order;
				after(() =>
					fireOrderEventNotifications({ event: "status_changed", order: refundedOrder, previousStatus: result.previousStatus, nextStatus: "refunded" }).catch(() => undefined),
				);
			}
		}

		const now = new Date();
		const claimed = await ReturnRequest.findOneAndUpdate(
			{ _id: id, status: from },
			{
				$set: {
					status: to,
					...(RESOLVED_STATUSES.includes(to) ? { resolvedAt: now } : {}),
					...(to === "closed" ? { closedAt: now } : {}),
				},
				...(refundedAmount > 0 ? { $inc: { refundedRupees: refundedAmount } } : {}),
				$push: { history: { from, to, actorKind: "staff", actorId: actor.id, actorName: actor.name, ...(note ? { note } : {}), occurredAt: now } },
			},
			{ new: true },
		).lean<ReturnRequestLean>();
		if (!claimed) {
			if (refundedAmount > 0) {
				logger.warn({ returnRequestId: id }, "Refund recorded but return request status claim lost a race");
			}
			return conflict(
				refundedAmount > 0
					? "The refund was recorded, but someone else updated this claim meanwhile. Refresh to see it."
					: "This claim was updated by someone else. Refresh and try again.",
			);
		}

		let restockedUnits = 0;
		if (to === "received" && body.restock && typeof body.restock === "object") {
			const decisions = new Map<string, boolean>();
			for (const [itemId, value] of Object.entries(body.restock as Record<string, unknown>)) {
				if (isValidId(itemId) && typeof value === "boolean") {
					decisions.set(itemId, value);
				}
			}
			const restock = await applyReturnRestockDecisions(id, decisions);
			restockedUnits = restock.restockedUnits;
			if (restock.restockedLines.length > 0) {
				after(() => dispatchStockAlertsForReleasedStock(restock.restockedLines));
			}
			if (restockedUnits > 0) {
				detailParts.push(`Restocked ${restockedUnits} unit${restockedUnits === 1 ? "" : "s"}`);
			}
		}
		if (note) {
			detailParts.push(note);
		}

		await recordActivity({ actor, action: "status_changed", resourceType: "return_request", resourceId: id, resourceLabel: claimed.orderNumber, detail: detailParts.join(" · ") });
		after(() => notifyCustomerOfReturnStatus(claimed, to));
		if (restockedUnits > 0 || orderStatusChanged) {
			bustAdminCaches([STOREFRONT_TAGS.catalog]);
		} else {
			bustAdminOnlyCaches();
		}

		return ok(await loadDetail(id));
	} catch (error) {
		return handleMongoError(error);
	}
}
