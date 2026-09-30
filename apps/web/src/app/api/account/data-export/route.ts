/**
 * `GET /api/account/data-export` — "Download my data" (A24): the signed-in
 * customer's profile, addresses, wishlist, orders, loyalty ledger, chat
 * thread metadata, reviews and stock alerts as a JSON attachment.
 * Rate limited per customer (it reads every collection).
 */

import { logger, notFound, serverError, unauthorized } from "@store/shared";

import { loadCustomerDataExport } from "@/lib/account/dataExport";
import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { getVerifiedCustomer } from "@/lib/server/customerSession";

export const dynamic = "force-dynamic";

const EXPORTS_PER_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

export async function GET(request: Request) {
	const customer = await getVerifiedCustomer();
	if (!customer) {
		return unauthorized();
	}
	const limited = await enforcePublicRateLimit(request, { scope: "account-data-export", identifier: customer.id, max: EXPORTS_PER_HOUR, windowMs: HOUR_MS });
	if (limited) {
		return limited;
	}
	try {
		const data = await loadCustomerDataExport(customer.id);
		if (!data) {
			return notFound("Account not found.");
		}
		const date = data.generatedAt.slice(0, 10);
		return new Response(JSON.stringify(data, null, 2), {
			headers: {
				"Content-Type": "application/json; charset=utf-8",
				"Content-Disposition": `attachment; filename="my-data-${date}.json"`,
				"Cache-Control": "no-store",
				"X-Content-Type-Options": "nosniff",
			},
		});
	} catch (error) {
		logger.error({ error }, "customer data export failed");
		return serverError("Could not prepare your data. Please try again.");
	}
}
