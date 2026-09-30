/**
 * `POST /api/stock-alerts` — "Notify me on WhatsApp" for a sold-out variant
 * (`type: "stock"`) or a price drop (`type: "price"`, optional target).
 * Signed-in customers use their account phone; guests enter a store-country
 * mobile number. One pending alert per phone + variant (re-subscribing
 * updates it). Sent by the admin variant / stock routes on restock or price
 * cut; deleted 90 days after sending.
 */

import { Types } from "mongoose";

import { connectDB, createStockAlertToken, isMongoDuplicateKeyError, pendingStockAlertExpiry, Product, StockAlert } from "@store/db";
import {
	badRequest,
	conflict,
	isStockAlertType,
	isStoreMobileNumber,
	isValidId,
	logger,
	maskPhone,
	normalizePhoneNumber,
	notFound,
	ok,
	parseBody,
	serverError,
	STORE_PHONE_EXAMPLE,
} from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { enforceSameOrigin } from "@/lib/api/sameOrigin";
import { getVerifiedCustomer } from "@/lib/server/customerSession";

export const dynamic = "force-dynamic";

const ALERTS_PER_IP_WINDOW = 10;
const ALERTS_PER_PHONE_PER_DAY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

interface AlertBody {
	productId?: unknown;
	variantId?: unknown;
	type?: unknown;
	phone?: unknown;
	targetPriceRupees?: unknown;
}

interface ProductLean {
	_id: Types.ObjectId;
	isActive?: boolean;
	isArchived?: boolean;
	variants?: Array<{ _id: Types.ObjectId; priceRupees: number; quantity: number; forceOutOfStock?: boolean }>;
}

export async function POST(request: Request) {
	const csrf = enforceSameOrigin(request);
	if (csrf) {
		return csrf;
	}
	const ipLimited = await enforcePublicRateLimit(request, { scope: "stock-alerts-ip", max: ALERTS_PER_IP_WINDOW });
	if (ipLimited) {
		return ipLimited;
	}
	const body = await parseBody<AlertBody>(request, { maxBytes: 2_000 });
	if (body instanceof Response) {
		return body;
	}
	if (!isValidId(body.productId) || !isValidId(body.variantId) || !isStockAlertType(body.type)) {
		return badRequest("Choose a product option first.");
	}

	const customer = await getVerifiedCustomer();
	const rawPhone = customer?.phoneNumber ?? (typeof body.phone === "string" ? body.phone : "");
	if (!customer && !isStoreMobileNumber(rawPhone)) {
		return badRequest(`Enter a valid mobile number, e.g. ${STORE_PHONE_EXAMPLE}.`);
	}
	const phone = normalizePhoneNumber(rawPhone);
	if (!phone) {
		return badRequest("Add a mobile number to your account first.");
	}
	const phoneLimited = await enforcePublicRateLimit(request, { scope: "stock-alerts-phone", identifier: phone, max: ALERTS_PER_PHONE_PER_DAY, windowMs: DAY_MS });
	if (phoneLimited) {
		return phoneLimited;
	}

	const target = Number(body.targetPriceRupees);
	const targetPriceRupees = body.type === "price" && Number.isFinite(target) && target > 0 ? Math.floor(target) : undefined;

	try {
		await connectDB();
		const product = await Product.findById(body.productId).select({ isActive: 1, isArchived: 1, variants: 1 }).lean<ProductLean>();
		const variant = product?.variants?.find((row) => String(row._id) === body.variantId);
		if (!product || product.isActive === false || product.isArchived === true || !variant) {
			return notFound("This product option is no longer available.");
		}
		const inStock = !variant.forceOutOfStock && variant.quantity > 0;
		if (body.type === "stock" && inStock) {
			return conflict("Good news — this option is in stock now.");
		}
		if (targetPriceRupees !== undefined && targetPriceRupees >= variant.priceRupees) {
			return badRequest("Pick a target price below the current price.");
		}

		const filter = { variantId: variant._id, phone, status: "pending" as const };
		await StockAlert.findOneAndUpdate(
			filter,
			{
				$set: {
					productId: product._id,
					type: body.type,
					priceAtSubscribeRupees: variant.priceRupees,
					...(customer ? { customerId: new Types.ObjectId(customer.id) } : {}),
					...(targetPriceRupees !== undefined ? { targetPriceRupees } : {}),
				},
				...(targetPriceRupees === undefined ? { $unset: { targetPriceRupees: "" } } : {}),
				$setOnInsert: { token: createStockAlertToken(), expiresAt: pendingStockAlertExpiry() },
			},
			{ upsert: true, runValidators: true },
		);
		return ok({ subscribed: true, phone: maskPhone(phone), type: body.type });
	} catch (error) {
		if (isMongoDuplicateKeyError(error)) {
			// Concurrent double-submit — the other request created it.
			return ok({ subscribed: true, phone: maskPhone(phone), type: body.type });
		}
		logger.error({ error }, "stock alert subscribe failed");
		return serverError("Could not save your alert. Please try again.");
	}
}
