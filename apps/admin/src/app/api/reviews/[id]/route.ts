/**
 * `PATCH /api/reviews/{id}` — approve / reject a review and/or set the
 * public store reply. Recomputes the product's denormalised rating and
 * busts the storefront catalog cache (PDP reviews, cards, JSON-LD).
 */

import { Types } from "mongoose";

import { connectDB, handleMongoError, Product, recomputeProductRating, Review } from "@store/db";
import { badRequest, isReviewStatus, isValidId, notFound, ok, parseBody, REVIEW_REPLY_MAX_LENGTH, sanitizeReviewText } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { toAdminReview } from "@/lib/reviews/reviewAdmin";
import { recordActivity } from "@/lib/services/activityLog";

interface PatchBody {
	status?: unknown;
	reply?: unknown;
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const { actor, response } = await requireSession("review_manage");
	if (response) {
		return response;
	}
	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid review id.");
	}
	const body = await parseBody<PatchBody>(request, { maxBytes: 4_000 });
	if (body instanceof Response) {
		return body;
	}
	const set: Record<string, unknown> = {};
	const unset: Record<string, ""> = {};
	if (body.status !== undefined) {
		if (!isReviewStatus(body.status)) {
			return badRequest("status must be pending, approved or rejected.");
		}
		set.status = body.status;
		set.moderatedAt = new Date();
		set.moderatedByUserId = new Types.ObjectId(actor.id);
	}
	if (body.reply !== undefined) {
		const reply = sanitizeReviewText(body.reply, REVIEW_REPLY_MAX_LENGTH);
		if (reply) {
			set.reply = { body: reply, repliedAt: new Date(), repliedByUserId: new Types.ObjectId(actor.id) };
		} else {
			unset.reply = "";
		}
	}
	if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
		return badRequest("Nothing to update.");
	}

	try {
		await connectDB();
		const updated = await Review.findByIdAndUpdate(
			id,
			{ ...(Object.keys(set).length > 0 ? { $set: set } : {}), ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}) },
			{ returnDocument: "after", runValidators: true },
		).lean();
		if (!updated) {
			return notFound("Review not found.");
		}
		const [product] = await Promise.all([
			Product.findById(updated.productId).select({ name: 1, slug: 1, categorySlug: 1 }).lean<{ name: string; slug: string; categorySlug: string }>(),
			recomputeProductRating(updated.productId),
		]);
		bustAdminCaches([STOREFRONT_TAGS.catalog]);
		await recordActivity({
			actor,
			action: body.status !== undefined ? "status_changed" : "updated",
			resourceType: "product",
			resourceId: String(updated.productId),
			resourceLabel: product?.name ?? "Product",
			detail: [body.status !== undefined ? `Review ${String(body.status)}` : "", body.reply !== undefined ? "Review reply updated" : ""].filter(Boolean).join(" · "),
		});
		return ok(toAdminReview(updated as unknown as Parameters<typeof toAdminReview>[0], product ?? undefined));
	} catch (error) {
		return handleMongoError(error);
	}
}
