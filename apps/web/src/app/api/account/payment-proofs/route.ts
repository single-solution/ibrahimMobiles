/**
 * Sign one direct upload (browser → storage) for a bank-transfer payment
 * screenshot. Body: { contentType, sizeBytes }. The signature pins both
 * (images only, ≤ 5 MB), the key is scoped to the signed-in customer, and
 * requests are rate limited. Returns { uploadUrl, publicUrl, headers } — PUT
 * the file to `uploadUrl` with `headers`, then save `publicUrl` with
 * `POST /api/orders/{orderNumber}/payment-proof`.
 */

import { badRequest, ok, parseBody, payloadTooLarge, serverError, unauthorized, unsupportedMediaType } from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { enforceSameOrigin } from "@/lib/api/sameOrigin";
import { PAYMENT_PROOF_UPLOAD_RULE } from "@/lib/orders/paymentProofUploads";
import { getVerifiedCustomer } from "@/lib/server/customerSession";
import { presignCustomerUpload } from "@/lib/uploads/customerPresign";

export const runtime = "nodejs";

const PRESIGN_RATE_LIMIT_SCOPE = "storefront-payment-proof-presign";
const PRESIGN_MAX_PER_WINDOW = 10;
const PRESIGN_WINDOW_MS = 60 * 60 * 1000;

export async function POST(request: Request) {
	const csrf = enforceSameOrigin(request);
	if (csrf) {
		return csrf;
	}

	const actor = await getVerifiedCustomer();
	if (!actor) {
		return unauthorized();
	}

	const limited = await enforcePublicRateLimit(request, {
		scope: PRESIGN_RATE_LIMIT_SCOPE,
		identifier: actor.id,
		max: PRESIGN_MAX_PER_WINDOW,
		windowMs: PRESIGN_WINDOW_MS,
	});
	if (limited) {
		return limited;
	}

	const body = await parseBody<{ contentType?: unknown; sizeBytes?: unknown }>(request);
	if (body instanceof Response) {
		return body;
	}

	const result = await presignCustomerUpload({ rule: PAYMENT_PROOF_UPLOAD_RULE, customerId: actor.id, contentType: body.contentType, sizeBytes: body.sizeBytes });
	if (!result.ok) {
		switch (result.status) {
			case 413:
				return payloadTooLarge(result.error);
			case 415:
				return unsupportedMediaType(result.error);
			case 503:
				return serverError(result.error);
			default:
				return badRequest(result.error);
		}
	}
	return ok({ uploadUrl: result.uploadUrl, publicUrl: result.publicUrl, headers: result.headers });
}
