import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

import { collectPhoneDigits, ORDER_MONEY_METHODS, phoneDigitsFromOrderUpdate, type OrderMoneyMethod } from "@store/shared";

export const ORDER_STATUSES = ["pending-payment", "awaiting-confirmation", "confirmed", "packed", "dispatched", "delivered", "cancelled", "refunded", "returned"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const DELIVERY_METHODS = ["courier", "pickup"] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];

export const PAYMENT_METHODS = ["bank-transfer", "cod", "card"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

const PRODUCT_NAME_MAX_LENGTH = 160;
const VARIANT_SUMMARY_MAX_LENGTH = 200;
const RECIPIENT_NAME_MAX_LENGTH = 120;
const PHONE_NUMBER_MAX_LENGTH = 32;
const CITY_MAX_LENGTH = 80;
const AREA_MAX_LENGTH = 120;
const STREET_MAX_LENGTH = 200;
const POSTAL_CODE_MAX_LENGTH = 16;
const NOTE_MAX_LENGTH = 500;
const ORDER_NUMBER_MAX_LENGTH = 32;
const CUSTOMER_NAME_MAX_LENGTH = 160;
const TRACKING_NOTE_MAX_LENGTH = 500;
const DISPATCH_VIDEO_URL_MAX_LENGTH = 1000;
const IDEMPOTENCY_KEY_MAX_LENGTH = 80;
const SNAPSHOT_SLUG_MAX_LENGTH = 120;
const SNAPSHOT_LABEL_MAX_LENGTH = 80;
const SNAPSHOT_URL_MAX_LENGTH = 1000;
const SERIAL_MAX_LENGTH = 64;
const COURIER_SLUG_MAX_LENGTH = 40;
const TRACKING_NUMBER_MAX_LENGTH = 80;
const PAYMENT_PROOF_REFERENCE_MAX_LENGTH = 120;

export interface OrderItemAttributes {
	/** Mongoose-generated when pushing into the parent doc. */
	_id?: mongoose.Types.ObjectId;
	productId: mongoose.Types.ObjectId;
	variantId: mongoose.Types.ObjectId;
	productName: string;
	variantSummary: string;
	unitPriceRupees: number;
	quantity: number;
	/** Catalog deal locked in at add-to-cart — audit trail even if offer is later removed. */
	appliedOfferId?: mongoose.Types.ObjectId;
	appliedOfferTitle?: string;
	appliedOfferLockedAt?: Date;
	/** Snapshots taken at placement so invoices / order pages never depend on the live catalog. */
	warrantyDays?: number;
	gradeSlug?: string;
	gradeLabel?: string;
	/** Product hero thumbnail URL at placement. */
	imageUrl?: string;
	productSlug?: string;
	categorySlug?: string;
	/** IMEI / serial per unit, captured by staff when packing (`validateLineSerials`). */
	serials?: string[];
}

interface OrderAddressAttributes {
	recipientName: string;
	phoneNumber: string;
	city: string;
	area?: string;
	street?: string;
	postalCode?: string;
}

export interface OrderTimelineEntryAttributes {
	/** Mongoose-generated when pushing into the parent doc. */
	_id?: mongoose.Types.ObjectId;
	status: OrderStatus;
	occurredAt: Date;
	note?: string;
}

export interface OrderPaymentProofAttributes {
	url: string;
	reference?: string;
	uploadedAt: Date;
}

/** Money received for an order (bank transfer confirmed, COD cash collected, advance…). See `@store/shared` orderPayments. */
export interface OrderPaymentRecordAttributes {
	_id?: mongoose.Types.ObjectId;
	amount: number;
	method: OrderMoneyMethod;
	reference?: string;
	proofUrl?: string;
	note?: string;
	recordedBy?: mongoose.Types.ObjectId;
	recordedByName?: string;
	recordedAt: Date;
}

/** Money paid back to the customer (partial or full). */
export interface OrderRefundRecordAttributes {
	_id?: mongoose.Types.ObjectId;
	amount: number;
	method: OrderMoneyMethod;
	reference?: string;
	reason: string;
	/** Set when the refund was issued from a return / warranty claim. */
	returnRequestId?: mongoose.Types.ObjectId;
	recordedBy?: mongoose.Types.ObjectId;
	recordedByName?: string;
	recordedAt: Date;
}

/** Why a shipped order came back. `rto` = return-to-origin (parcel refused / undeliverable). */
export const ORDER_RETURN_REASONS = ["rto", "customer-return"] as const;
export type OrderReturnReason = (typeof ORDER_RETURN_REASONS)[number];

interface OrderTotalsAttributes {
	subtotalRupees: number;
	shippingRupees: number;
	discountRupees: number;
	paymentSurchargeRupees: number;
	totalRupees: number;
}

export interface OrderAttributes {
	orderNumber: string;
	customerId: mongoose.Types.ObjectId;
	customerSnapshot: { name: string; phoneNumber: string; city: string };
	status: OrderStatus;
	items: OrderItemAttributes[];
	delivery: DeliveryMethod;
	payment: PaymentMethod;
	address?: OrderAddressAttributes;
	totals: OrderTotalsAttributes;
	timeline: OrderTimelineEntryAttributes[];
	trackingNote?: string;
	dispatchVideoUrl?: string;
	/** Courier slug from the `couriersJson` store setting (`parseCourierList`). */
	courier?: string;
	/** Courier consignment / tracking number. */
	trackingNumber?: string;
	/** Bank-transfer screenshot + reference uploaded by the customer from the order page. */
	paymentProof?: OrderPaymentProofAttributes;
	estimatedDeliveryAt?: Date;
	pointsEarned: number;
	pointsRedeemed: number;
	/**
	 * True while this order is holding variant stock (decremented at placement).
	 * Flipped to false when the order is cancelled / refunded / returned and the
	 * stock is returned to the pool — gates release so it can't run twice.
	 */
	inventoryReserved: boolean;
	/**
	 * Client-supplied key that makes placement idempotent: a retried submission
	 * with the same key returns the original order instead of creating a second.
	 */
	idempotencyKey?: string;
	/**
	 * Unpaid bank-transfer orders release their stock when this passes — the
	 * `/api/cron/expire-orders` job cancels them. Cleared once the order leaves
	 * `pending-payment`.
	 */
	reservationExpiresAt?: Date;
	/** Offers whose `usageCount` this order incremented at placement. */
	offerUsageIds?: mongoose.Types.ObjectId[];
	/**
	 * Per-order side-effect ledger. Each flag is flipped atomically *before*
	 * the matching balance / counter change so a retried or concurrent
	 * transition can never apply it twice.
	 */
	offerUsageReleased?: boolean;
	loyaltyEarnCredited?: boolean;
	loyaltyEarnReversed?: boolean;
	loyaltyRedeemRefunded?: boolean;
	/** Legacy PK payment gateway reference (PayFast basket / Rapid payment id). */
	gatewayPaymentRef?: string;
	/** Legacy — which gateway handled the online payment (online checkout was removed). */
	gatewayProvider?: "payfast" | "rapid-gateway";
	/** Array of admin User IDs who have viewed this order. */
	seenByAdminIds: mongoose.Types.ObjectId[];
	placedAt: Date;
	/**
	 * Normalized phone digits (`phoneFingerprint` — last 10 in PK) of the
	 * customer snapshot and recipient phones. Maintained by a pre-validate
	 * hook; backfill legacy orders with `scripts/backfill-phone-digits.mjs`.
	 * Backs the admin phone search (equality on the multikey index).
	 */
	phoneDigits?: string[];
	/** Payments received (append-only ledger). */
	payments?: OrderPaymentRecordAttributes[];
	/** Refunds paid out (append-only ledger). */
	refunds?: OrderRefundRecordAttributes[];
	/**
	 * COD advance the customer must pay by bank transfer before dispatch
	 * (`codAdvanceRupees` / `codAdvancePercent` settings). Such orders start
	 * `pending-payment`; the balance is collected in cash on delivery.
	 */
	codAdvanceRupees?: number;
	/** Set when the order is marked `returned` — `rto` counts toward the customer's RTO flag. */
	returnReason?: OrderReturnReason;
	/** Side-effect flag: this order's RTO was already added to `Customer.returnToOriginCount`. */
	rtoCounted?: boolean;
}

export type OrderDoc = HydratedDocument<OrderAttributes>;

const MONEY_REFERENCE_MAX_LENGTH = 120;
const MONEY_NOTE_MAX_LENGTH = 500;
const MONEY_PROOF_URL_MAX_LENGTH = 1000;
const MONEY_ACTOR_NAME_MAX_LENGTH = 160;

const paymentRecordSchema = new Schema<OrderPaymentRecordAttributes>(
	{
		amount: { type: Number, required: true, min: 1 },
		method: { type: String, enum: ORDER_MONEY_METHODS, required: true },
		reference: { type: String, trim: true, maxlength: MONEY_REFERENCE_MAX_LENGTH },
		proofUrl: { type: String, trim: true, maxlength: MONEY_PROOF_URL_MAX_LENGTH },
		note: { type: String, trim: true, maxlength: MONEY_NOTE_MAX_LENGTH },
		recordedBy: { type: Schema.Types.ObjectId, ref: "User" },
		recordedByName: { type: String, trim: true, maxlength: MONEY_ACTOR_NAME_MAX_LENGTH },
		recordedAt: { type: Date, required: true, default: () => new Date() },
	},
	{ _id: true, timestamps: false },
);

const refundRecordSchema = new Schema<OrderRefundRecordAttributes>(
	{
		amount: { type: Number, required: true, min: 1 },
		method: { type: String, enum: ORDER_MONEY_METHODS, required: true },
		reference: { type: String, trim: true, maxlength: MONEY_REFERENCE_MAX_LENGTH },
		reason: { type: String, required: true, trim: true, maxlength: MONEY_NOTE_MAX_LENGTH },
		returnRequestId: { type: Schema.Types.ObjectId, ref: "ReturnRequest" },
		recordedBy: { type: Schema.Types.ObjectId, ref: "User" },
		recordedByName: { type: String, trim: true, maxlength: MONEY_ACTOR_NAME_MAX_LENGTH },
		recordedAt: { type: Date, required: true, default: () => new Date() },
	},
	{ _id: true, timestamps: false },
);

const orderItemSchema = new Schema<OrderItemAttributes>(
	{
		productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
		variantId: { type: Schema.Types.ObjectId, required: true },
		productName: { type: String, required: true, trim: true, maxlength: PRODUCT_NAME_MAX_LENGTH },
		variantSummary: { type: String, required: true, trim: true, maxlength: VARIANT_SUMMARY_MAX_LENGTH },
		unitPriceRupees: { type: Number, required: true, min: 0 },
		quantity: { type: Number, required: true, min: 1, default: 1 },
		appliedOfferId: { type: Schema.Types.ObjectId, ref: "Offer" },
		appliedOfferTitle: { type: String, trim: true, maxlength: PRODUCT_NAME_MAX_LENGTH },
		appliedOfferLockedAt: { type: Date },
		warrantyDays: { type: Number, min: 0 },
		gradeSlug: { type: String, trim: true, maxlength: SNAPSHOT_SLUG_MAX_LENGTH },
		gradeLabel: { type: String, trim: true, maxlength: SNAPSHOT_LABEL_MAX_LENGTH },
		imageUrl: { type: String, trim: true, maxlength: SNAPSHOT_URL_MAX_LENGTH },
		productSlug: { type: String, trim: true, maxlength: SNAPSHOT_SLUG_MAX_LENGTH },
		categorySlug: { type: String, trim: true, maxlength: SNAPSHOT_SLUG_MAX_LENGTH },
		serials: { type: [{ type: String, trim: true, maxlength: SERIAL_MAX_LENGTH }], default: undefined },
	},
	{ _id: true, timestamps: false },
);

const addressSchema = new Schema<OrderAddressAttributes>(
	{
		recipientName: { type: String, required: true, trim: true, maxlength: RECIPIENT_NAME_MAX_LENGTH },
		phoneNumber: { type: String, required: true, trim: true, maxlength: PHONE_NUMBER_MAX_LENGTH },
		city: { type: String, required: true, trim: true, maxlength: CITY_MAX_LENGTH },
		area: { type: String, trim: true, maxlength: AREA_MAX_LENGTH },
		street: { type: String, trim: true, maxlength: STREET_MAX_LENGTH },
		postalCode: { type: String, trim: true, maxlength: POSTAL_CODE_MAX_LENGTH },
	},
	{ _id: false, timestamps: false },
);

const timelineSchema = new Schema<OrderTimelineEntryAttributes>(
	{
		status: { type: String, enum: ORDER_STATUSES, required: true },
		occurredAt: { type: Date, required: true, default: () => new Date() },
		note: { type: String, trim: true, maxlength: NOTE_MAX_LENGTH },
	},
	{ _id: true, timestamps: false },
);

const totalsSchema = new Schema<OrderTotalsAttributes>(
	{
		subtotalRupees: { type: Number, required: true, min: 0 },
		shippingRupees: { type: Number, required: true, min: 0, default: 0 },
		discountRupees: { type: Number, required: true, min: 0, default: 0 },
		paymentSurchargeRupees: { type: Number, required: true, min: 0, default: 0 },
		totalRupees: { type: Number, required: true, min: 0 },
	},
	{ _id: false, timestamps: false },
);

const orderSchema = new Schema<OrderAttributes>(
	{
		orderNumber: {
			type: String,
			required: true,
			unique: true,
			trim: true,
			maxlength: ORDER_NUMBER_MAX_LENGTH,
		},
		customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
		customerSnapshot: {
			name: { type: String, required: true, trim: true, maxlength: CUSTOMER_NAME_MAX_LENGTH },
			phoneNumber: { type: String, required: true, trim: true, maxlength: PHONE_NUMBER_MAX_LENGTH },
			city: { type: String, required: true, trim: true, maxlength: CITY_MAX_LENGTH },
		},
		// Indexed via `{ status, placedAt }` below (a single-field status index was redundant).
		status: { type: String, enum: ORDER_STATUSES, required: true },
		items: { type: [orderItemSchema], required: true },
		delivery: { type: String, enum: DELIVERY_METHODS, required: true },
		payment: { type: String, enum: PAYMENT_METHODS, required: true },
		address: { type: addressSchema },
		totals: { type: totalsSchema, required: true },
		timeline: { type: [timelineSchema], default: [] },
		trackingNote: { type: String, trim: true, maxlength: TRACKING_NOTE_MAX_LENGTH },
		dispatchVideoUrl: { type: String, trim: true, maxlength: DISPATCH_VIDEO_URL_MAX_LENGTH },
		courier: { type: String, trim: true, lowercase: true, maxlength: COURIER_SLUG_MAX_LENGTH },
		trackingNumber: { type: String, trim: true, maxlength: TRACKING_NUMBER_MAX_LENGTH },
		paymentProof: {
			type: new Schema<OrderPaymentProofAttributes>(
				{
					url: { type: String, required: true, trim: true, maxlength: SNAPSHOT_URL_MAX_LENGTH },
					reference: { type: String, trim: true, maxlength: PAYMENT_PROOF_REFERENCE_MAX_LENGTH },
					uploadedAt: { type: Date, required: true },
				},
				{ _id: false, timestamps: false },
			),
			default: undefined,
		},
		estimatedDeliveryAt: { type: Date },
		pointsEarned: { type: Number, required: true, min: 0, default: 0 },
		pointsRedeemed: { type: Number, required: true, min: 0, default: 0 },
		inventoryReserved: { type: Boolean, required: true, default: false },
		idempotencyKey: { type: String, trim: true, maxlength: IDEMPOTENCY_KEY_MAX_LENGTH },
		reservationExpiresAt: { type: Date },
		offerUsageIds: { type: [{ type: Schema.Types.ObjectId, ref: "Offer" }], default: undefined },
		offerUsageReleased: { type: Boolean },
		loyaltyEarnCredited: { type: Boolean },
		loyaltyEarnReversed: { type: Boolean },
		loyaltyRedeemRefunded: { type: Boolean },
		gatewayPaymentRef: { type: String, trim: true, maxlength: 200, index: true, sparse: true },
		gatewayProvider: { type: String, enum: ["payfast", "rapid-gateway"], trim: true },
		seenByAdminIds: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [] },
		placedAt: { type: Date, required: true, default: () => new Date() },
		phoneDigits: { type: [{ type: String, trim: true, maxlength: 16 }], default: undefined },
		payments: { type: [paymentRecordSchema], default: undefined },
		refunds: { type: [refundRecordSchema], default: undefined },
		codAdvanceRupees: { type: Number, min: 0 },
		returnReason: { type: String, enum: ORDER_RETURN_REASONS },
		rtoCounted: { type: Boolean },
	},
	{ timestamps: true },
);

orderSchema.index({ status: 1, placedAt: -1 });
// Admin phone search (`phoneDigits` equality, multikey; sparse keeps un-backfilled orders out).
orderSchema.index({ phoneDigits: 1 }, { sparse: true });

// Keep `phoneDigits` in step with the snapshot / recipient phones on every
// create and document save (placement uses `create`, admin edits `save`).
orderSchema.pre<HydratedDocument<OrderAttributes>>("validate", function orderPhoneDigits() {
	const digits = collectPhoneDigits([this.customerSnapshot?.phoneNumber, this.address?.phoneNumber]);
	this.phoneDigits = digits.length > 0 ? digits : undefined;
});

// Query-style writes that touch a phone (e.g. anonymization) keep `phoneDigits`
// in step: scrubbed phones clear it, new phones are added.
orderSchema.pre(["updateOne", "updateMany", "findOneAndUpdate"], function orderPhoneDigitsOnUpdate() {
	const update = this.getUpdate() as Record<string, unknown> | null;
	const { touched, digits } = phoneDigitsFromOrderUpdate(update);
	if (!touched || !update) {
		return;
	}
	if (digits.length === 0) {
		this.setUpdate({ ...update, $unset: { ...((update.$unset as Record<string, unknown>) ?? {}), phoneDigits: "" } });
		return;
	}
	this.setUpdate({ ...update, $addToSet: { ...((update.$addToSet as Record<string, unknown>) ?? {}), phoneDigits: { $each: digits } } });
});
orderSchema.index({ placedAt: -1 });
// Idempotent placement: a retried submission reuses its key. Scoped per
// customer (placement looks the key up per customer); partial so legacy
// orders without a key don't collide. Replaces the old global
// `idempotencyKey_1` index — run scripts/migrate-order-indexes.mjs in prod
// (autoIndex is off there).
orderSchema.index({ customerId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } }, name: "customerId_1_idempotencyKey_1" });
// Backs the reservation-expiry cron (pending-payment orders past their hold).
orderSchema.index({ status: 1, reservationExpiresAt: 1 }, { partialFilterExpression: { reservationExpiresAt: { $exists: true } }, name: "status_1_reservationExpiresAt_1" });
// Backs the referential-integrity check inside DELETE /api/admin/products/[id]
// and any "orders containing product X" lookup the admin reports drive.
orderSchema.index({ "items.productId": 1 });

export const Order: Model<OrderAttributes> = (mongoose.models.Order as Model<OrderAttributes>) ?? mongoose.model<OrderAttributes>("Order", orderSchema);
