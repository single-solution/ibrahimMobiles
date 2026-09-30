/**
 * Signed-in customer wishlist.
 *   GET  → `{ entries }`
 *   PUT  `{ productId, saved }` → add / remove one product
 *   POST `{ entries }` → merge the guest (localStorage) list after sign-in
 */

import { badRequest, isValidId, isWishlistProductId, logger, notFound, ok, parseBody, serverError, unauthorized, WISHLIST_MAX_ITEMS } from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { enforceSameOrigin } from "@/lib/api/sameOrigin";
import { getVerifiedCustomer } from "@/lib/server/customerSession";
import { getCustomerWishlist, mergeCustomerWishlist, setCustomerWishlistItem } from "@/lib/wishlist/wishlistServer";

export const dynamic = "force-dynamic";

const WISHLIST_WRITES_PER_MINUTE = 60;

async function authorize(request: Request, mutation: boolean) {
	if (mutation) {
		const csrf = enforceSameOrigin(request);
		if (csrf) return { response: csrf };
	}
	const customer = await getVerifiedCustomer();
	if (!customer) return { response: unauthorized() };
	if (mutation) {
		const limited = await enforcePublicRateLimit(request, { scope: "account-wishlist", identifier: customer.id, max: WISHLIST_WRITES_PER_MINUTE, windowMs: 60_000 });
		if (limited) return { response: limited };
	}
	return { customer };
}

export async function GET(request: Request) {
	const { customer, response } = await authorize(request, false);
	if (!customer) return response;
	try {
		return ok({ entries: await getCustomerWishlist(customer.id) });
	} catch (error) {
		logger.error({ error }, "wishlist read failed");
		return serverError("Could not load your wishlist.");
	}
}

export async function PUT(request: Request) {
	const { customer, response } = await authorize(request, true);
	if (!customer) return response;
	const body = await parseBody<{ productId?: unknown; saved?: unknown }>(request, { maxBytes: 1_000 });
	if (body instanceof Response) return body;
	if (!isValidId(body.productId) || typeof body.saved !== "boolean") {
		return badRequest("productId and saved are required.");
	}
	try {
		const entries = await setCustomerWishlistItem(customer.id, body.productId.toLowerCase(), body.saved);
		return entries ? ok({ entries }) : notFound("Product not found.");
	} catch (error) {
		logger.error({ error }, "wishlist update failed");
		return serverError("Could not update your wishlist.");
	}
}

export async function POST(request: Request) {
	const { customer, response } = await authorize(request, true);
	if (!customer) return response;
	const body = await parseBody<{ entries?: unknown }>(request, { maxBytes: 16_000 });
	if (body instanceof Response) return body;
	const raw = Array.isArray(body.entries) ? body.entries.slice(0, WISHLIST_MAX_ITEMS) : [];
	const guest = raw
		.filter(
			(entry): entry is { productId: string; addedAt?: unknown } =>
				Boolean(entry) && typeof entry === "object" && isWishlistProductId((entry as { productId?: unknown }).productId),
		)
		.map((entry) => ({ productId: entry.productId, addedAt: typeof entry.addedAt === "string" ? entry.addedAt : undefined }));
	try {
		return ok({ entries: await mergeCustomerWishlist(customer.id, guest) });
	} catch (error) {
		logger.error({ error }, "wishlist merge failed");
		return serverError("Could not merge your wishlist.");
	}
}
