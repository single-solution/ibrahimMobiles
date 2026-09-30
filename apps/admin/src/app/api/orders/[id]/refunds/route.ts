/**
 * Record a refund paid back to the customer (review A22).
 *
 * POST body: { amount, method, reference?, reason }
 *
 * The refund can never exceed what the order still holds (Σ payments −
 * Σ refunds, checked atomically in `recordOrderRefund`). A refund that covers
 * everything paid moves the order to `refunded` (stock / loyalty side effects
 * run through the normal pipeline); a partial refund keeps the status and the
 * admin shows a "Partially refunded" badge.
 */

import { after } from "next/server";

import { connectDB, dispatchStockAlertsForReleasedStock, fireOrderEventNotifications, handleMongoError, recordOrderRefund } from "@store/db";
import {
	badRequest,
	conflict,
	formatPrice,
	isOrderMoneyMethod,
	isValidId,
	notFound,
	ok,
	ORDER_MONEY_METHOD_LABELS,
	ORDER_MONEY_NOTE_MAX_LENGTH,
	ORDER_MONEY_REFERENCE_MAX_LENGTH,
	parseBody,
	parseMoneyAmount,
} from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, bustAdminOnlyCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { recordActivity } from "@/lib/services/activityLog";
import { toOrderDetailResponse } from "@/lib/orders/orderMoneyResponse";
import type { OrderLean } from "@/lib/serializers/order";

interface RouteContext {
	params: Promise<{ id: string }>;
}

interface RecordRefundBody {
	amount?: unknown;
	method?: unknown;
	reference?: unknown;
	reason?: unknown;
}

const MIN_REASON_CHARS = 3;

export async function POST(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("order_refund");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	const body = await parseBody<RecordRefundBody>(request);
	if (body instanceof Response) {
		return body;
	}

	const amount = parseMoneyAmount(body.amount);
	if (typeof amount !== "number") {
		return badRequest(amount.error);
	}
	if (!isOrderMoneyMethod(body.method)) {
		return badRequest("Choose how the refund was paid.");
	}
	const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, ORDER_MONEY_NOTE_MAX_LENGTH) : "";
	if (reason.length < MIN_REASON_CHARS) {
		return badRequest("Add a short reason for the refund.");
	}
	const reference = typeof body.reference === "string" && body.reference.trim() ? body.reference.trim().slice(0, ORDER_MONEY_REFERENCE_MAX_LENGTH) : undefined;

	await connectDB();
	try {
		const result = await recordOrderRefund({ orderId: id, amount, method: body.method, reference, reason, actor: { id: actor.id, name: actor.name } });
		if (!result.ok) {
			return result.error === "not-found"
				? notFound("Order not found")
				: conflict("Refund is more than the order still holds. Record the payment first, or refund a smaller amount.");
		}
		const { order, statusChanged, previousStatus, fullyRefunded, releasedStock } = result;

		if (releasedStock.length > 0) {
			after(() => dispatchStockAlertsForReleasedStock(releasedStock));
		}
		if (statusChanged) {
			after(() => fireOrderEventNotifications({ event: "status_changed", order, previousStatus, nextStatus: "refunded" }).catch(() => undefined));
		}

		await recordActivity({
			actor,
			action: "refund_recorded",
			resourceType: "order",
			resourceId: id,
			resourceLabel: order.orderNumber,
			detail: [
				`${formatPrice(amount)} · ${ORDER_MONEY_METHOD_LABELS[body.method]}`,
				reason,
				fullyRefunded ? "Fully refunded" : "Partial refund",
				statusChanged ? `Status → ${previousStatus} to refunded` : "",
			]
				.filter(Boolean)
				.join(" · "),
		});
		if (statusChanged) {
			bustAdminCaches([STOREFRONT_TAGS.catalog]);
		} else {
			bustAdminOnlyCaches();
		}

		return ok(await toOrderDetailResponse(order.toObject() as unknown as OrderLean));
	} catch (error) {
		return handleMongoError(error);
	}
}
