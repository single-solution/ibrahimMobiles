/**
 * Record money received on an order (review A22).
 *
 * POST body: { amount, method, reference?, proofUrl?, note?, confirmOrder? }
 *
 * `confirmOrder: true` also moves an unconfirmed order (`pending-payment` —
 * a verified bank transfer or COD advance) to `confirmed` in the same call;
 * that needs `order_update` on top of `payments_record`. COD cash collected at
 * delivery is recorded the same way with `method: "cash"`.
 */

import { after } from "next/server";

import { applyOrderTransition, claimOrderStatusTransition, connectDB, fireOrderEventNotifications, handleMongoError, Order, recordOrderPayment } from "@store/db";
import {
	badRequest,
	conflict,
	forbidden,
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
import { hasPermission } from "@/lib/permissions";
import { recordActivity } from "@/lib/services/activityLog";
import { toOrderDetailResponse } from "@/lib/orders/orderMoneyResponse";
import type { OrderLean } from "@/lib/serializers/order";

interface RouteContext {
	params: Promise<{ id: string }>;
}

interface RecordPaymentBody {
	amount?: unknown;
	method?: unknown;
	reference?: unknown;
	proofUrl?: unknown;
	note?: unknown;
	confirmOrder?: unknown;
}

const PROOF_URL_MAX_LENGTH = 1000;

function optionalString(value: unknown, max: number): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

export async function POST(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("payments_record");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	const body = await parseBody<RecordPaymentBody>(request);
	if (body instanceof Response) {
		return body;
	}

	const amount = parseMoneyAmount(body.amount);
	if (typeof amount !== "number") {
		return badRequest(amount.error);
	}
	if (!isOrderMoneyMethod(body.method)) {
		return badRequest("Choose how the payment was made.");
	}
	const proofUrl = optionalString(body.proofUrl, PROOF_URL_MAX_LENGTH);
	if (proofUrl && !/^https?:\/\//i.test(proofUrl)) {
		return badRequest("Proof must be a link (https://…).");
	}
	const confirmOrder = body.confirmOrder === true;
	if (confirmOrder && !hasPermission(actor, "order_update")) {
		return forbidden("You do not have permission to confirm orders.");
	}

	await connectDB();
	try {
		const existing = await Order.findById(id).select("status orderNumber").lean<{ status: string; orderNumber: string }>();
		if (!existing) {
			return notFound("Order not found");
		}
		if (existing.status === "cancelled" || existing.status === "refunded") {
			return conflict("This order is closed — record a refund instead if money needs to go back.");
		}

		const updated = await recordOrderPayment({
			orderId: id,
			amount,
			method: body.method,
			reference: optionalString(body.reference, ORDER_MONEY_REFERENCE_MAX_LENGTH),
			proofUrl,
			note: optionalString(body.note, ORDER_MONEY_NOTE_MAX_LENGTH),
			actor: { id: actor.id, name: actor.name },
		});
		if (!updated) {
			return notFound("Order not found");
		}

		let order = updated;
		let statusChanged = false;
		if (confirmOrder && updated.status === "pending-payment") {
			const claimed = await claimOrderStatusTransition({
				orderId: updated._id,
				fromStatuses: ["pending-payment"],
				toStatus: "confirmed",
				timelineNote: `Payment of ${formatPrice(amount)} received — order confirmed.`,
			});
			if (claimed) {
				await applyOrderTransition({ order: claimed, previousStatus: "pending-payment", nextStatus: "confirmed", actor });
				order = claimed;
				statusChanged = true;
				after(() => fireOrderEventNotifications({ event: "payment_confirmed", order: claimed, previousStatus: "pending-payment", nextStatus: "confirmed" }).catch(() => undefined));
			}
		}

		await recordActivity({
			actor,
			action: "payment_recorded",
			resourceType: "order",
			resourceId: id,
			resourceLabel: updated.orderNumber,
			detail: [`${formatPrice(amount)} · ${ORDER_MONEY_METHOD_LABELS[body.method]}`, statusChanged ? "Order confirmed" : ""].filter(Boolean).join(" · "),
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
