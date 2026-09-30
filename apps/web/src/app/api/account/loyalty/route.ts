/**
 * Signed-in customer's loyalty points history.
 *
 * GET /api/account/loyalty?page=1&limit=10
 *
 * Newest first; `limit` is clamped to 1–50 (default 10). Scoped to the
 * verified session customer only — never accepts a customer id. Returns
 * `{ items: [], total: 0 }` when the customer has no loyalty account.
 */

import { logger, ok, PER_MINUTE_WINDOW_MS, serverError, unauthorized } from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { clampLoyaltyHistoryQuery, getAccountLoyaltyHistory, type LoyaltyHistoryPage } from "@/lib/core/accountLoyalty";
import { getVerifiedCustomer } from "@/lib/server/customerSession";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** History pages per customer per minute — "Show more" clicks, with headroom. */
const LOYALTY_HISTORY_REQUESTS_PER_MINUTE = 30;

export async function GET(request: Request) {
	const actor = await getVerifiedCustomer();
	if (!actor) {
		return unauthorized();
	}

	const limited = await enforcePublicRateLimit(request, {
		scope: "storefront-loyalty-history",
		identifier: actor.id,
		max: LOYALTY_HISTORY_REQUESTS_PER_MINUTE,
		windowMs: PER_MINUTE_WINDOW_MS,
	});
	if (limited) {
		return limited;
	}

	const searchParams = new URL(request.url).searchParams;
	const query = clampLoyaltyHistoryQuery(searchParams.get("page"), searchParams.get("limit"));
	try {
		const history = await getAccountLoyaltyHistory(actor.id, query);
		return ok<LoyaltyHistoryPage>(history ?? { items: [], total: 0, ...query, expiry: null, expiryMonths: 0 });
	} catch (error) {
		logger.error({ error, customerId: actor.id }, "account loyalty history failed");
		return serverError("Failed to load points history.");
	}
}
