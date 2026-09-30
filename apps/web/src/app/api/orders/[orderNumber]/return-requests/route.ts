/**
 * Customer return / warranty / exchange claims for one of their orders.
 *
 * POST body: { type, reason, details?, items: [{ orderItemId, quantity }], photos?: string[] }
 *
 * Server-authoritative: the order must belong to the signed-in customer, be
 * delivered, each line must still be inside the window for `type`
 * (moneyback days / warranty days) and have unclaimed units, and every photo
 * URL must come from this customer's own presigned uploads
 * (`/api/account/return-photos`). Staff are emailed after the response.
 */

import { after } from "next/server";
import { Types } from "mongoose";

import { handleMongoError, notifyStaffOfReturnRequest, ReturnRequest } from "@store/db";
import {
	badRequest,
	conflict,
	created,
	isReturnRequestReason,
	isReturnRequestType,
	logger,
	notFound,
	parseBody,
	RETURN_REQUEST_DETAILS_MAX_LENGTH,
	RETURN_REQUEST_MAX_PHOTOS,
	unauthorized,
} from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { enforceSameOrigin } from "@/lib/api/sameOrigin";
import { buildOrderReturnsView, loadOrderForClaims, loadReturnRequestsForOrder } from "@/lib/returns/accountReturns";
import { RETURN_PHOTO_UPLOAD_RULE } from "@/lib/returns/returnPhotoUploads";
import { getVerifiedCustomer } from "@/lib/server/customerSession";
import { isCustomerUploadUrl } from "@/lib/uploads/customerPresign";

const CREATE_RATE_LIMIT_SCOPE = "storefront-return-request";
const CREATE_MAX_PER_WINDOW = 5;
const CREATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_ITEMS_PER_REQUEST = 20;

interface RouteContext {
	params: Promise<{ orderNumber: string }>;
}

interface CreateReturnRequestBody {
	type?: unknown;
	reason?: unknown;
	details?: unknown;
	items?: unknown;
	photos?: unknown;
}

export async function POST(request: Request, { params }: RouteContext) {
	const csrf = enforceSameOrigin(request);
	if (csrf) {
		return csrf;
	}

	const actor = await getVerifiedCustomer();
	if (!actor) {
		return unauthorized();
	}

	const limited = await enforcePublicRateLimit(request, {
		scope: CREATE_RATE_LIMIT_SCOPE,
		identifier: actor.id,
		max: CREATE_MAX_PER_WINDOW,
		windowMs: CREATE_WINDOW_MS,
	});
	if (limited) {
		return limited;
	}

	const body = await parseBody<CreateReturnRequestBody>(request);
	if (body instanceof Response) {
		return body;
	}

	const { orderNumber: rawOrderNumber } = await params;
	const orderNumber = rawOrderNumber?.trim();
	if (!orderNumber) {
		return badRequest("Order number is required.");
	}
	if (!isReturnRequestType(body.type)) {
		return badRequest("Choose return, exchange or warranty.");
	}
	if (!isReturnRequestReason(body.reason)) {
		return badRequest("Choose a reason.");
	}
	const type = body.type;
	const reason = body.reason;
	const details = typeof body.details === "string" ? body.details.trim().slice(0, RETURN_REQUEST_DETAILS_MAX_LENGTH) : "";
	if (reason === "other" && details.length < 5) {
		return badRequest("Tell us a little about the problem.");
	}

	if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MAX_ITEMS_PER_REQUEST) {
		return badRequest("Choose at least one item.");
	}
	const requestedLines = new Map<string, number>();
	for (const raw of body.items as unknown[]) {
		const line = raw as { orderItemId?: unknown; quantity?: unknown };
		const quantity = Number(line?.quantity);
		if (typeof line?.orderItemId !== "string" || !Types.ObjectId.isValid(line.orderItemId) || !Number.isInteger(quantity) || quantity < 1) {
			return badRequest("Each item needs a valid line and quantity.");
		}
		requestedLines.set(line.orderItemId, (requestedLines.get(line.orderItemId) ?? 0) + quantity);
	}

	const rawPhotos = Array.isArray(body.photos) ? (body.photos as unknown[]) : [];
	if (rawPhotos.length > RETURN_REQUEST_MAX_PHOTOS) {
		return badRequest(`Attach up to ${RETURN_REQUEST_MAX_PHOTOS} photos.`);
	}
	const photos: string[] = [];
	for (const photo of rawPhotos) {
		if (typeof photo !== "string" || !(await isCustomerUploadUrl(photo, RETURN_PHOTO_UPLOAD_RULE, actor.id))) {
			return badRequest("One of the photos could not be verified. Please upload it again.");
		}
		photos.push(photo);
	}

	try {
		const order = await loadOrderForClaims(actor.id, orderNumber);
		if (!order) {
			return notFound("Order not found.");
		}
		if (order.status !== "delivered") {
			return conflict("Returns and warranty claims open once the order is delivered.");
		}
		const existing = await loadReturnRequestsForOrder(order._id);
		const view = await buildOrderReturnsView(order, existing);
		const lineById = new Map(view.items.map((item) => [item.orderItemId, item]));
		const orderLineById = new Map((order.items ?? []).map((line) => [String(line._id), line]));

		const items = [];
		for (const [orderItemId, quantity] of requestedLines) {
			const claimable = lineById.get(orderItemId);
			const orderLine = orderLineById.get(orderItemId);
			if (!claimable || !orderLine) {
				return badRequest("One of the items isn't part of this order.");
			}
			const window = claimable.windows[type];
			if (!window.eligible) {
				return conflict(`${claimable.productName}: ${window.reason ?? "not eligible."}`);
			}
			if (quantity > claimable.claimableQuantity) {
				return conflict(`${claimable.productName}: only ${claimable.claimableQuantity} unit(s) can still be claimed.`);
			}
			const serial = Array.isArray(orderLine.serials) && orderLine.serials.length === 1 ? orderLine.serials[0] : undefined;
			items.push({
				orderItemId: orderLine._id,
				productId: orderLine.productId,
				variantId: orderLine.variantId,
				productName: orderLine.productName,
				variantSummary: orderLine.variantSummary ?? "",
				quantity,
				...(serial ? { serial } : {}),
			});
		}

		const doc = await ReturnRequest.create({
			orderId: order._id,
			orderNumber: order.orderNumber,
			customerId: order.customerId,
			customerSnapshot: { name: order.customerSnapshot?.name ?? "Customer", phoneNumber: order.customerSnapshot?.phoneNumber ?? actor.phoneNumber ?? "" },
			type,
			reason,
			details: details || undefined,
			items,
			photos,
			status: "requested",
			history: [{ to: "requested", actorKind: "customer", actorId: actor.id, occurredAt: new Date() }],
		});

		after(() =>
			notifyStaffOfReturnRequest(doc.toObject()).catch((error: unknown) => {
				logger.warn({ error, orderNumber }, "Return request staff notification failed");
			}),
		);

		return created({ id: doc._id.toString(), status: doc.status });
	} catch (error) {
		return handleMongoError(error);
	}
}
