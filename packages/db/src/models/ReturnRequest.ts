import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

import {
	RETURN_REQUEST_DETAILS_MAX_LENGTH,
	RETURN_REQUEST_MAX_PHOTOS,
	RETURN_REQUEST_NOTE_MAX_LENGTH,
	RETURN_REQUEST_REASONS,
	RETURN_REQUEST_STATUSES,
	RETURN_REQUEST_TYPES,
	type ReturnRequestReason,
	type ReturnRequestStatus,
	type ReturnRequestType,
} from "@store/shared";

/**
 * Return / warranty / exchange claim raised by a customer against a delivered
 * order. State machine + eligibility live in `@store/shared` returnRequests.ts.
 * Staff move it through the admin Returns queue; every transition is appended
 * to `history` (audit trail) and customers see the current status on their
 * order page.
 */

const PRODUCT_NAME_MAX_LENGTH = 160;
const VARIANT_SUMMARY_MAX_LENGTH = 200;
const SERIAL_MAX_LENGTH = 64;
const PHOTO_URL_MAX_LENGTH = 1000;
const ACTOR_NAME_MAX_LENGTH = 160;
const ORDER_NUMBER_MAX_LENGTH = 32;
const CUSTOMER_NAME_MAX_LENGTH = 160;
const PHONE_NUMBER_MAX_LENGTH = 32;

export const RETURN_REQUEST_ACTOR_KINDS = ["customer", "staff", "system"] as const;
export type ReturnRequestActorKind = (typeof RETURN_REQUEST_ACTOR_KINDS)[number];

export interface ReturnRequestItemAttributes {
	_id?: mongoose.Types.ObjectId;
	/** `Order.items[]._id` of the claimed line. */
	orderItemId: mongoose.Types.ObjectId;
	productId: mongoose.Types.ObjectId;
	variantId: mongoose.Types.ObjectId;
	productName: string;
	variantSummary: string;
	quantity: number;
	serial?: string;
	/** Staff decision when the item was received: restock it or not. */
	restock?: boolean;
	/** Side-effect flag — the restock `$inc` already ran for this line. */
	restocked?: boolean;
}

export interface ReturnRequestNoteAttributes {
	_id?: mongoose.Types.ObjectId;
	note: string;
	authorUserId?: mongoose.Types.ObjectId;
	authorName: string;
	createdAt: Date;
}

export interface ReturnRequestHistoryAttributes {
	_id?: mongoose.Types.ObjectId;
	from?: ReturnRequestStatus;
	to: ReturnRequestStatus;
	actorKind: ReturnRequestActorKind;
	actorId?: string;
	actorName?: string;
	note?: string;
	occurredAt: Date;
}

export interface ReturnRequestAttributes {
	orderId: mongoose.Types.ObjectId;
	orderNumber: string;
	customerId: mongoose.Types.ObjectId;
	customerSnapshot: { name: string; phoneNumber: string };
	type: ReturnRequestType;
	reason: ReturnRequestReason;
	details?: string;
	items: ReturnRequestItemAttributes[];
	photos: string[];
	status: ReturnRequestStatus;
	staffNotes: ReturnRequestNoteAttributes[];
	history: ReturnRequestHistoryAttributes[];
	/** Refund recorded on the order through this claim (sum). */
	refundedRupees?: number;
	/** When the claim reached a final outcome (refunded / replaced / repaired / rejected). */
	resolvedAt?: Date;
	closedAt?: Date;
}

export type ReturnRequestDoc = HydratedDocument<ReturnRequestAttributes>;

const itemSchema = new Schema<ReturnRequestItemAttributes>(
	{
		orderItemId: { type: Schema.Types.ObjectId, required: true },
		productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
		variantId: { type: Schema.Types.ObjectId, required: true },
		productName: { type: String, required: true, trim: true, maxlength: PRODUCT_NAME_MAX_LENGTH },
		variantSummary: { type: String, trim: true, maxlength: VARIANT_SUMMARY_MAX_LENGTH, default: "" },
		quantity: { type: Number, required: true, min: 1 },
		serial: { type: String, trim: true, maxlength: SERIAL_MAX_LENGTH },
		restock: { type: Boolean },
		restocked: { type: Boolean },
	},
	{ _id: true, timestamps: false },
);

const noteSchema = new Schema<ReturnRequestNoteAttributes>(
	{
		note: { type: String, required: true, trim: true, maxlength: RETURN_REQUEST_NOTE_MAX_LENGTH },
		authorUserId: { type: Schema.Types.ObjectId, ref: "User" },
		authorName: { type: String, required: true, trim: true, maxlength: ACTOR_NAME_MAX_LENGTH },
		createdAt: { type: Date, required: true, default: () => new Date() },
	},
	{ _id: true, timestamps: false },
);

const historySchema = new Schema<ReturnRequestHistoryAttributes>(
	{
		from: { type: String, enum: RETURN_REQUEST_STATUSES },
		to: { type: String, enum: RETURN_REQUEST_STATUSES, required: true },
		actorKind: { type: String, enum: RETURN_REQUEST_ACTOR_KINDS, required: true },
		actorId: { type: String, trim: true, maxlength: 64 },
		actorName: { type: String, trim: true, maxlength: ACTOR_NAME_MAX_LENGTH },
		note: { type: String, trim: true, maxlength: RETURN_REQUEST_NOTE_MAX_LENGTH },
		occurredAt: { type: Date, required: true, default: () => new Date() },
	},
	{ _id: true, timestamps: false },
);

const returnRequestSchema = new Schema<ReturnRequestAttributes>(
	{
		orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
		orderNumber: { type: String, required: true, trim: true, maxlength: ORDER_NUMBER_MAX_LENGTH },
		customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
		customerSnapshot: {
			name: { type: String, required: true, trim: true, maxlength: CUSTOMER_NAME_MAX_LENGTH },
			phoneNumber: { type: String, required: true, trim: true, maxlength: PHONE_NUMBER_MAX_LENGTH },
		},
		type: { type: String, enum: RETURN_REQUEST_TYPES, required: true },
		reason: { type: String, enum: RETURN_REQUEST_REASONS, required: true },
		details: { type: String, trim: true, maxlength: RETURN_REQUEST_DETAILS_MAX_LENGTH },
		items: {
			type: [itemSchema],
			required: true,
			validate: { validator: (items: unknown[]) => Array.isArray(items) && items.length > 0, message: "A claim needs at least one item." },
		},
		photos: {
			type: [{ type: String, trim: true, maxlength: PHOTO_URL_MAX_LENGTH }],
			default: [],
			validate: { validator: (photos: unknown[]) => photos.length <= RETURN_REQUEST_MAX_PHOTOS, message: `At most ${RETURN_REQUEST_MAX_PHOTOS} photos.` },
		},
		status: { type: String, enum: RETURN_REQUEST_STATUSES, required: true, default: "requested" },
		staffNotes: { type: [noteSchema], default: [] },
		history: { type: [historySchema], default: [] },
		refundedRupees: { type: Number, min: 0 },
		resolvedAt: { type: Date },
		closedAt: { type: Date },
	},
	{ timestamps: true },
);

// Admin queue (filter by status, newest first) and per-order / per-customer lookups.
returnRequestSchema.index({ status: 1, createdAt: -1 });
returnRequestSchema.index({ createdAt: -1 });
returnRequestSchema.index({ orderId: 1, createdAt: -1 });
returnRequestSchema.index({ customerId: 1, createdAt: -1 });

export const ReturnRequest: Model<ReturnRequestAttributes> =
	(mongoose.models.ReturnRequest as Model<ReturnRequestAttributes>) ?? mongoose.model<ReturnRequestAttributes>("ReturnRequest", returnRequestSchema);
