/**
 * Authenticated storefront order placement.
 *
 * Critical security/UX rules:
 *
 *   - **Never trust client prices.** Every line's price is re-read from the
 *     DB and re-computed server-side (`lib/orders/pricing.ts`).
 *   - **Placement is all-or-nothing.** Stock, offer usage, loyalty debit and
 *     the order insert run in one transaction (`lib/orders/placement.ts`).
 *   - **Placement is idempotent.** A client-supplied `idempotencyKey`
 *     (unique per customer) makes a retried or parallel submission return the
 *     original order instead of duplicating it.
 *   - **Customer identity comes from the session.** The client can submit a
 *     display name/address, but never chooses the customer record. The
 *     profile is only updated once the order has been placed.
 *   - **Unconfirmed orders don't hold stock forever.** Bank-transfer orders
 *     (and COD orders with an advance) get a `reservationExpiresAt`; plain COD
 *     orders start `awaiting-confirmation` with a `codConfirmationHours`
 *     deadline (see `/api/cron/expire-orders`). A customer can hold at most
 *     `MAX_OPEN_UNCONFIRMED_ORDERS` of either kind at once.
 *   - **COD safety.** Blocked customers can't order; COD respects the
 *     `codMaxOrderRupees` cap and the optional advance / repeat-RTO rules
 *     (`resolveCodCheckout` in `@store/shared`).
 *   - **Body & rate limits.** parseBody enforces a fixed body cap;
 *     enforcePublicRateLimit caps placements per signed-in customer within the
 *     short-burst window (see SHORT_BURST_WINDOW_MS).
 *
 * Payment methods: bank transfer and cash on delivery only (online card
 * checkout was removed; `card` remains a stored value on legacy orders).
 *
 * Loyalty points are earned only when the order transitions to `delivered`;
 * redeemed points are debited atomically as part of placement.
 */

import { type Types } from "mongoose";

import {
	connectDB,
	Customer,
	getStoreSettings,
	isMongoDuplicateKeyErrorOn,
	LoyaltyAccount,
	Offer as OfferModel,
	Product as ProductModel,
	type CustomerAttributes,
	type OfferAttributes,
} from "@store/db";
import {
	FIELD_LIMITS,
	badRequest,
	conflict,
	created,
	forbidden,
	getPaymentMethods,
	hasBankTransferDetailsConfigured,
	isValidationError,
	logger,
	orderPaymentToCheckoutId,
	parseBody,
	resolveCodCheckout,
	serverError,
	SHORT_BURST_WINDOW_MS,
	toActiveOffer,
	unauthorized,
	validateString,
} from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { enforceSameOrigin } from "@/lib/api/sameOrigin";
import { applyCatalogVisibility, resolveCatalogVisibility } from "@/lib/core/queries";
import { scheduleOrderPlacedNotifications, scheduleSoldOutCatalogRefresh } from "@/lib/orders/notifications";
import {
	countOpenUnconfirmedOrders,
	findOrderByIdempotencyKey,
	placeOrder,
	PlacementRejected,
	syncCustomerProfileAfterOrder,
	type ExistingOrderSummary,
} from "@/lib/orders/placement";
import { loadGradeLabelsForItems } from "@/lib/orders/gradeLabels";
import { priceOrder } from "@/lib/orders/pricing";
import { resolveOrderItems, type CatalogProduct } from "@/lib/orders/resolveItems";
import {
	ALLOWED_DELIVERY,
	isDeliveryMethod,
	isPaymentMethod,
	mergeCheckoutAddress,
	MIN_NAME_CHARS,
	MIN_PHONE_CHARS,
	parseAddress,
	parseIdempotencyKey,
	parseOrderLines,
	parseRedeemPoints,
	resolveCustomerCity,
	type OrderBody,
	type ResolvedAddressValue,
} from "@/lib/orders/validation";
import { getVerifiedCustomer } from "@/lib/server/customerSession";

/** Max order placements per IP+phone per `SHORT_BURST_WINDOW_MS`. */
const MAX_ORDERS_PER_WINDOW = 5;
/** Max unconfirmed (`pending-payment` + `awaiting-confirmation`) orders one customer may hold at once — each one reserves stock. */
const MAX_OPEN_UNCONFIRMED_ORDERS = 3;

function existingOrderResponse(order: ExistingOrderSummary) {
	return created({
		id: order._id.toString(),
		orderNumber: order.orderNumber,
		totalRupees: order.totals.totalRupees,
		pointsEarned: order.pointsEarned,
		pointsRedeemed: order.pointsRedeemed,
	});
}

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
		scope: "storefront-order",
		identifier: actor.phoneNumber ?? actor.id,
		max: MAX_ORDERS_PER_WINDOW,
		windowMs: SHORT_BURST_WINDOW_MS,
	});
	if (limited) {
		return limited;
	}

	const parsed = await parseBody<OrderBody>(request);
	if (parsed instanceof Response) {
		return parsed;
	}
	const body = parsed;

	if (!isDeliveryMethod(body.delivery)) {
		return badRequest(`delivery must be one of: ${ALLOWED_DELIVERY.join(", ")}.`);
	}
	const delivery = body.delivery;
	if (!isPaymentMethod(body.payment)) {
		return badRequest("Choose bank transfer or cash on delivery.");
	}
	const payment = body.payment;

	const parsedLines = parseOrderLines(body.items);
	if ("error" in parsedLines) {
		return badRequest(parsedLines.error);
	}

	const idempotencyKey = parseIdempotencyKey(body.idempotencyKey);
	if (!idempotencyKey) {
		return badRequest("Missing idempotency key. Refresh checkout and try again.");
	}

	await connectDB();

	// Idempotency: a retried submission (double-click, flaky network, second
	// tab) reuses its key — return the original order instead of placing a new
	// one. The per-customer unique index closes the simultaneous-request race
	// at insert time (handled in the catch below the same way).
	const priorOrder = await findOrderByIdempotencyKey(actor.id, idempotencyKey);
	if (priorOrder) {
		return existingOrderResponse(priorOrder);
	}

	const existingCustomer = await Customer.findById(actor.id).lean<CustomerAttributes & { _id: Types.ObjectId }>();
	if (!existingCustomer) {
		return unauthorized();
	}
	if (existingCustomer.isBlocked) {
		const { whatsappNumber } = await getStoreSettings();
		const contact = whatsappNumber ? ` on WhatsApp at +${whatsappNumber}` : " on WhatsApp";
		return forbidden(`We can't accept online orders from this account right now. Please message us${contact} and we'll help you place your order.`);
	}

	const customerNameInput = typeof body.customer?.name === "string" && body.customer.name.trim().length > 0 ? body.customer.name : existingCustomer.name;
	const nameResult = validateString(customerNameInput, {
		label: "Name",
		min: MIN_NAME_CHARS,
		max: FIELD_LIMITS.personName,
	});
	if (isValidationError(nameResult)) {
		return badRequest(nameResult.error);
	}

	const phoneResult = validateString(existingCustomer.phoneNumber, {
		label: "Phone",
		min: MIN_PHONE_CHARS,
		max: FIELD_LIMITS.phoneNumber,
	});
	if (isValidationError(phoneResult)) {
		return badRequest(phoneResult.error);
	}

	const profileCity = resolveCustomerCity(existingCustomer.city);

	// Address (incl. city) required for courier deliveries — we never ship without one.
	let address: ResolvedAddressValue | undefined;
	if (delivery === "courier") {
		const addressResult = parseAddress(body.address, {
			fallbackName: nameResult,
			fallbackPhone: phoneResult,
			fallbackCity: profileCity,
		});
		if ("error" in addressResult) {
			return badRequest(addressResult.error);
		}
		address = addressResult.value;
	}
	const customerCity = address?.city ?? profileCity;

	const productFilter: Record<string, unknown> = {
		_id: { $in: parsedLines.productIds },
		isActive: true,
		isArchived: { $ne: true },
	};
	applyCatalogVisibility(productFilter, await resolveCatalogVisibility());
	const products = await ProductModel.find(productFilter).lean<CatalogProduct[]>();
	const resolvedItems = resolveOrderItems(parsedLines.lines, new Map(products.map((doc) => [doc._id.toString(), doc])));
	if ("conflict" in resolvedItems) {
		return conflict(resolvedItems.conflict);
	}

	// Discount %, fees and free-delivery threshold come from `StoreSettings`
	// so the admin can change them without a deploy.
	const settings = await getStoreSettings();
	const checkoutPaymentId = orderPaymentToCheckoutId(payment);
	if (!checkoutPaymentId || !getPaymentMethods(settings).some((method) => method.id === checkoutPaymentId)) {
		return badRequest("This payment method is not available right now.");
	}

	const openUnconfirmedOrders = await countOpenUnconfirmedOrders(existingCustomer._id);
	if (openUnconfirmedOrders >= MAX_OPEN_UNCONFIRMED_ORDERS) {
		return conflict(`You already have ${openUnconfirmedOrders} orders waiting for payment or confirmation. Complete or cancel one from your account before placing another.`);
	}

	const pointsRedeemed = parseRedeemPoints(body.loyalty?.redeemPoints);
	if (typeof pointsRedeemed !== "number") {
		return badRequest(pointsRedeemed.error);
	}

	const lockedOfferIds = Array.from(new Set(resolvedItems.map((line) => line.appliedOfferId).filter((offerId): offerId is string => Boolean(offerId))));
	const [lockedOfferDocs, offerDocs, loyaltyAccount] = await Promise.all([
		lockedOfferIds.length > 0 ? OfferModel.find({ _id: { $in: lockedOfferIds }, isActive: true }).lean<(OfferAttributes & { _id: Types.ObjectId })[]>() : Promise.resolve([]),
		OfferModel.find({ isActive: true }).sort({ sortOrder: 1, createdAt: -1, _id: 1 }).lean<(OfferAttributes & { _id: Types.ObjectId })[]>(),
		pointsRedeemed > 0 ? LoyaltyAccount.findOne({ customerId: existingCustomer._id }).select("balance").lean<{ balance: number }>() : Promise.resolve(null),
	]);

	const pricing = priceOrder({
		items: resolvedItems,
		activeOffers: offerDocs.map(toActiveOffer),
		lockedOffers: lockedOfferDocs.map(toActiveOffer),
		paymentMethod: checkoutPaymentId,
		isCashOnDelivery: payment === "cod",
		isCourierDelivery: delivery === "courier",
		settings,
		pointsRedeemed,
		loyaltyBalance: loyaltyAccount ? loyaltyAccount.balance : null,
	});
	if ("error" in pricing) {
		return badRequest(pricing.error);
	}

	let codAdvanceRupees = 0;
	if (payment === "cod") {
		const codDecision = resolveCodCheckout({
			totalRupees: pricing.totals.totalRupees,
			settings,
			returnToOriginCount: existingCustomer.returnToOriginCount,
			canCollectAdvance: hasBankTransferDetailsConfigured(settings),
		});
		if (!codDecision.ok) {
			return conflict(codDecision.message);
		}
		codAdvanceRupees = codDecision.advanceRupees;
	}

	let placedOrder;
	try {
		placedOrder = await placeOrder({
			customerId: existingCustomer._id,
			customerSnapshot: { name: nameResult, phoneNumber: phoneResult, city: customerCity },
			items: resolvedItems,
			delivery,
			payment,
			address,
			pricing,
			idempotencyKey,
			gradeLabels: await loadGradeLabelsForItems(resolvedItems),
			codAdvanceRupees,
			codConfirmationHours: settings.codConfirmationHours,
		});
	} catch (error) {
		if (error instanceof PlacementRejected) {
			return error.response;
		}
		// A duplicate idempotency key means a parallel submission won the race —
		// return that order exactly like the up-front prior-order lookup.
		if (isMongoDuplicateKeyErrorOn(error, "idempotencyKey")) {
			const winner = await findOrderByIdempotencyKey(existingCustomer._id, idempotencyKey);
			if (winner) {
				return existingOrderResponse(winner);
			}
			return conflict("This order is already being placed. Check your account's orders in a moment.");
		}
		logger.error({ error }, "Failed to create storefront order");
		return serverError("Could not place order. Please try again.");
	}

	await syncCustomerProfileAfterOrder({
		customerId: existingCustomer._id,
		orderNumber: placedOrder.orderNumber,
		name: nameResult,
		city: customerCity,
		addresses: address ? mergeCheckoutAddress(existingCustomer.addresses ?? [], address) : undefined,
	});

	scheduleOrderPlacedNotifications(placedOrder, placedOrder.status);
	scheduleSoldOutCatalogRefresh(placedOrder);

	return created({
		id: placedOrder._id.toString(),
		orderNumber: placedOrder.orderNumber,
		totalRupees: pricing.totals.totalRupees,
		pointsEarned: pricing.pointsEarned,
		pointsRedeemed: pricing.pointsRedeemed,
		...(codAdvanceRupees > 0 ? { codAdvanceRupees } : {}),
		...(pricing.droppedOfferLocks.length > 0 ? { droppedOfferLocks: pricing.droppedOfferLocks } : {}),
	});
}
