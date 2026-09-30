/**
 * `POST /api/customers/{id}/anonymize` `{ confirm: true }` — irreversible
 * data-rights erase (A24). Scrubs the customer's name / phone / addresses /
 * notes / wishlist, the snapshots on their orders (totals, items and
 * statuses are kept for accounting), deletes their chats and stock alerts,
 * and blanks their review text. Owner / manager only (`customer_manage`).
 */

import { anonymizeCustomer, connectDB, Customer, getStoreSettings, handleMongoError } from "@store/db";
import { badRequest, conflict, isValidId, notFound, ok, parseBody } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, bustAdminOnlyCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { toCustomerResponse, type CustomerLean } from "@/lib/serializers/customer";
import { loadCustomerOrderStats } from "@/lib/server/customerOrderStats";
import { recordActivity } from "@/lib/services/activityLog";

interface RouteContext {
	params: Promise<{ id: string }>;
}

export async function POST(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("customer_manage");
	if (response) {
		return response;
	}
	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}
	const body = await parseBody<{ confirm?: unknown }>(request, { maxBytes: 200 });
	if (body instanceof Response) {
		return body;
	}
	if (body.confirm !== true) {
		return badRequest("Confirm the anonymization to continue.");
	}

	await connectDB();
	try {
		const existing = await Customer.findById(id).select({ name: 1, anonymizedAt: 1 }).lean<{ name: string; anonymizedAt?: Date }>();
		if (!existing) {
			return notFound("Customer not found");
		}
		if (existing.anonymizedAt) {
			return conflict("This customer is already anonymized.");
		}
		const result = await anonymizeCustomer(id);
		if (!result) {
			return notFound("Customer not found");
		}
		await recordActivity({
			actor,
			action: "updated",
			resourceType: "customer",
			resourceId: id,
			// The label is what the log keeps — never the erased name.
			resourceLabel: "Anonymized customer",
			detail: `Anonymized (data-rights request): ${result.ordersScrubbed} orders scrubbed, ${result.inquiriesDeleted} chats deleted, ${result.stockAlertsDeleted} alerts deleted, ${result.reviewsScrubbed} reviews blanked`,
		});
		bustAdminOnlyCaches();
		if (result.reviewsScrubbed > 0) {
			bustAdminCaches([STOREFRONT_TAGS.catalog]);
		}
		const doc = await Customer.findById(id).lean<CustomerLean>();
		if (!doc) {
			return notFound("Customer not found");
		}
		const stat = await loadCustomerOrderStats(doc._id);
		return ok(toCustomerResponse(doc, stat, (await getStoreSettings()).rtoWarningThreshold));
	} catch (error) {
		return handleMongoError(error);
	}
}
