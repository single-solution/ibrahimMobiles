/**
 * `POST /api/account/reviews` — the signed-in customer reviews one product
 * from one of their DELIVERED orders. Verified purchase by construction;
 * one review per customer + product + order (unique index); stored as
 * `pending` until staff approve it in admin → Reviews.
 */

import { Types } from "mongoose";

import { connectDB, isMongoDuplicateKeyError, Review } from "@store/db";
import {
	badRequest,
	conflict,
	forbidden,
	isValidId,
	logger,
	notFound,
	ok,
	parseBody,
	REVIEWABLE_ORDER_STATUS,
	reviewerDisplayName,
	serverError,
	unauthorized,
	validateReviewInput,
} from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { enforceSameOrigin } from "@/lib/api/sameOrigin";
import { loadOrderForReview } from "@/lib/reviews/orderReviews";
import { getVerifiedCustomer } from "@/lib/server/customerSession";

export const dynamic = "force-dynamic";

/** Reviews per customer per hour — generous for a real multi-item order, useless for spam. */
const REVIEWS_PER_HOUR = 10;
const HOUR_MS = 60 * 60 * 1000;

interface CreateReviewBody {
	orderNumber?: unknown;
	productId?: unknown;
	rating?: unknown;
	title?: unknown;
	body?: unknown;
}

export async function POST(request: Request) {
	const csrf = enforceSameOrigin(request);
	if (csrf) {
		return csrf;
	}
	const customer = await getVerifiedCustomer();
	if (!customer) {
		return unauthorized();
	}
	const limited = await enforcePublicRateLimit(request, { scope: "account-reviews", identifier: customer.id, max: REVIEWS_PER_HOUR, windowMs: HOUR_MS });
	if (limited) {
		return limited;
	}

	const parsed = await parseBody<CreateReviewBody>(request, { maxBytes: 8_000 });
	if (parsed instanceof Response) {
		return parsed;
	}
	const orderNumber = typeof parsed.orderNumber === "string" ? parsed.orderNumber.trim().slice(0, 40) : "";
	if (!orderNumber || !isValidId(parsed.productId)) {
		return badRequest("Choose the order and product you are reviewing.");
	}
	const validated = validateReviewInput(parsed);
	if (!validated.ok) {
		return badRequest(validated.error);
	}

	try {
		const order = await loadOrderForReview(customer.id, orderNumber);
		if (!order) {
			return notFound("Order not found.");
		}
		if (order.status !== REVIEWABLE_ORDER_STATUS) {
			return forbidden("You can review items once your order has been delivered.");
		}
		const item = order.items.find((line) => String(line.productId) === parsed.productId);
		if (!item) {
			return badRequest("That product is not part of this order.");
		}
		await connectDB();
		const review = await Review.create({
			productId: item.productId,
			variantId: item.variantId,
			customerId: new Types.ObjectId(customer.id),
			orderId: order._id,
			orderNumber: order.orderNumber,
			rating: validated.value.rating,
			title: validated.value.title || undefined,
			body: validated.value.body,
			reviewerName: reviewerDisplayName(customer.name),
			variantSummary: item.variantSummary?.slice(0, 200),
			status: "pending",
			verifiedPurchase: true,
		});
		return ok({ id: String(review._id), status: review.status });
	} catch (error) {
		if (isMongoDuplicateKeyError(error)) {
			return conflict("You have already reviewed this item for this order.");
		}
		logger.error({ error }, "review create failed");
		return serverError("Could not save your review. Please try again.");
	}
}
