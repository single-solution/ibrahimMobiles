/**
 * Block / unblock a customer from placing storefront orders (COD safety, A12).
 *
 * PUT body: { isBlocked: boolean, reason?: string } — a reason is required
 * when blocking (staff-only; the customer sees a generic message with the
 * store WhatsApp number). Returns the customer's risk flags.
 */

import { BLOCKED_REASON_MAX_LENGTH, connectDB, Customer, getStoreSettings, handleMongoError } from "@store/db";
import { badRequest, isValidId, notFound, ok, parseBody } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { bustAdminOnlyCaches } from "@/lib/cached";
import { toCustomerRisk } from "@/lib/orders/orderCustomerRisk";
import { recordActivity } from "@/lib/services/activityLog";

interface RouteContext {
	params: Promise<{ id: string }>;
}

const MIN_REASON_CHARS = 3;

export async function PUT(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("customer_manage");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	const body = await parseBody<{ isBlocked?: unknown; reason?: unknown }>(request);
	if (body instanceof Response) {
		return body;
	}
	if (typeof body.isBlocked !== "boolean") {
		return badRequest("isBlocked must be true or false.");
	}
	const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, BLOCKED_REASON_MAX_LENGTH) : "";
	if (body.isBlocked && reason.length < MIN_REASON_CHARS) {
		return badRequest("Add a short reason so the team knows why this customer is blocked.");
	}

	await connectDB();
	try {
		const update = body.isBlocked
			? { $set: { isBlocked: true, blockedReason: reason, blockedAt: new Date(), blockedByUserId: actor.id } }
			: { $set: { isBlocked: false }, $unset: { blockedReason: "", blockedAt: "", blockedByUserId: "" } };
		const doc = await Customer.findByIdAndUpdate(id, update, { new: true, runValidators: true })
			.select({ name: 1, isBlocked: 1, blockedReason: 1, blockedAt: 1, returnToOriginCount: 1 })
			.lean<{ name: string; isBlocked?: boolean; blockedReason?: string; blockedAt?: Date; returnToOriginCount?: number }>();
		if (!doc) {
			return notFound("Customer not found");
		}

		await recordActivity({
			actor,
			action: body.isBlocked ? "blocked" : "unblocked",
			resourceType: "customer",
			resourceId: id,
			resourceLabel: doc.name,
			detail: body.isBlocked ? reason : undefined,
		});
		bustAdminOnlyCaches();

		const { rtoWarningThreshold } = await getStoreSettings();
		return ok({ risk: toCustomerRisk(doc, rtoWarningThreshold), blockedAt: doc.blockedAt?.toISOString() });
	} catch (error) {
		return handleMongoError(error);
	}
}
