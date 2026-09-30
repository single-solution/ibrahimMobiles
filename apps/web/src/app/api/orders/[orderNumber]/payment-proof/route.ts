/**
 * Attach a bank-transfer payment screenshot (+ optional transaction
 * reference) to one of the signed-in customer's unpaid orders.
 *
 * POST body: { url, reference? } — `url` must be a public URL minted by this
 * customer's own presigned upload (`POST /api/account/payment-proofs`).
 * Only bank-transfer orders still `pending-payment` accept a proof; a new
 * upload replaces the previous one. Staff are emailed after the response.
 */

import { after } from "next/server";

import { connectDB, fireOrderEventNotifications, handleMongoError, Order as OrderModel } from "@store/db";
import { badRequest, conflict, logger, notFound, ok, parseBody, sanitizePaymentReference, unauthorized } from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { enforceSameOrigin } from "@/lib/api/sameOrigin";
import { PAYMENT_PROOF_UPLOAD_RULE } from "@/lib/orders/paymentProofUploads";
import { getVerifiedCustomer } from "@/lib/server/customerSession";
import { isCustomerUploadUrl } from "@/lib/uploads/customerPresign";

export const runtime = "nodejs";

const SAVE_RATE_LIMIT_SCOPE = "storefront-payment-proof";
const SAVE_MAX_PER_WINDOW = 10;
const SAVE_WINDOW_MS = 60 * 60 * 1000;

interface RouteContext {
	params: Promise<{ orderNumber: string }>;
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
		scope: SAVE_RATE_LIMIT_SCOPE,
		identifier: actor.id,
		max: SAVE_MAX_PER_WINDOW,
		windowMs: SAVE_WINDOW_MS,
	});
	if (limited) {
		return limited;
	}

	const { orderNumber: rawOrderNumber } = await params;
	const orderNumber = rawOrderNumber?.trim();
	if (!orderNumber) {
		return badRequest("Order number is required.");
	}

	const body = await parseBody<{ url?: unknown; reference?: unknown }>(request);
	if (body instanceof Response) {
		return body;
	}
	if (!(await isCustomerUploadUrl(body.url, PAYMENT_PROOF_UPLOAD_RULE, actor.id))) {
		return badRequest("Upload the screenshot again — the file link wasn't recognised.");
	}
	const url = body.url as string;
	const reference = sanitizePaymentReference(body.reference);

	await connectDB();
	try {
		const uploadedAt = new Date();
		// Conditional write: only this customer's unpaid bank-transfer order
		// (or a cash-on-delivery order whose advance is paid by bank transfer).
		const updated = await OrderModel.findOneAndUpdate(
			{ orderNumber, customerId: actor.id, status: "pending-payment", $or: [{ payment: "bank-transfer" }, { payment: "cod", codAdvanceRupees: { $gt: 0 } }] },
			{ $set: { paymentProof: { url, ...(reference ? { reference } : {}), uploadedAt } } },
			{ new: true },
		);
		if (!updated) {
			const exists = await OrderModel.exists({ orderNumber, customerId: actor.id });
			return exists ? conflict("This order is no longer waiting for a bank transfer.") : notFound("Order not found.");
		}

		after(() =>
			fireOrderEventNotifications({
				event: "payment_proof",
				order: updated,
				nextStatus: updated.status,
				staffNote: `Payment screenshot: ${url}${reference ? `\nReference: ${reference}` : ""}`,
			}).catch((error: unknown) => {
				logger.warn({ error, orderNumber }, "Payment proof staff notification failed");
			}),
		);

		return ok({ paymentProof: { url, reference, uploadedAt: uploadedAt.toISOString() } });
	} catch (error) {
		return handleMongoError(error);
	}
}
