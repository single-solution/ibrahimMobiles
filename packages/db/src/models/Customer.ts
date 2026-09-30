import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

import { phoneDigitsForUpdate, phoneFingerprint } from "@store/shared";

const ADDRESS_LABEL_MAX_LENGTH = 60;
const RECIPIENT_NAME_MAX_LENGTH = 120;
const PHONE_NUMBER_MAX_LENGTH = 32;
const CITY_MAX_LENGTH = 80;
const AREA_MAX_LENGTH = 120;
const STREET_MAX_LENGTH = 200;
const POSTAL_CODE_MAX_LENGTH = 16;
const CUSTOMER_NAME_MAX_LENGTH = 160;
const NOTES_MAX_LENGTH = 2_000;
export const BLOCKED_REASON_MAX_LENGTH = 300;

export interface CustomerAddressAttributes {
	/** Mongoose-generated when pushing into the parent doc. */
	_id?: mongoose.Types.ObjectId;
	label?: string;
	recipientName: string;
	phoneNumber: string;
	city: string;
	area?: string;
	street?: string;
	postalCode?: string;
	isDefault: boolean;
}

export interface CustomerAttributes {
	name: string;
	phoneNumber: string;
	city: string;
	isLoyaltyMember: boolean;
	notes?: string;
	addresses: CustomerAddressAttributes[];
	/** Array of admin User IDs who have viewed this customer. */
	seenByAdminIds: mongoose.Types.ObjectId[];
	/** Optional account hookup once we open public sign-up. */
	userId?: mongoose.Types.ObjectId;
	/**
	 * Normalized phone digits (`phoneFingerprint` of `phoneNumber` — last 10 in
	 * PK) for admin phone search. Maintained by hooks below; backfill legacy
	 * rows with `scripts/backfill-phone-digits.mjs`.
	 */
	phoneDigits?: string;
	/** Saved products (newest first, capped at `WISHLIST_MAX_ITEMS`). */
	wishlist?: CustomerWishlistEntryAttributes[];
	/** Set when staff anonymized the customer (A24) — PII scrubbed, order totals kept. */
	anonymizedAt?: Date;
	/** Staff blocked this customer from placing storefront orders. */
	isBlocked?: boolean;
	/** Internal reason for the block (shown to staff only). */
	blockedReason?: string;
	blockedAt?: Date;
	blockedByUserId?: mongoose.Types.ObjectId;
	/** Orders that came back undelivered (dispatched → returned with reason `rto`). */
	returnToOriginCount?: number;
}

export interface CustomerWishlistEntryAttributes {
	productId: mongoose.Types.ObjectId;
	addedAt: Date;
}

const wishlistEntrySchema = new Schema<CustomerWishlistEntryAttributes>(
	{
		productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
		addedAt: { type: Date, required: true, default: () => new Date() },
	},
	{ _id: false },
);

const addressSchema = new Schema<CustomerAddressAttributes>(
	{
		label: { type: String, trim: true, maxlength: ADDRESS_LABEL_MAX_LENGTH },
		recipientName: { type: String, required: true, trim: true, maxlength: RECIPIENT_NAME_MAX_LENGTH },
		phoneNumber: { type: String, required: true, trim: true, maxlength: PHONE_NUMBER_MAX_LENGTH },
		city: { type: String, required: true, trim: true, maxlength: CITY_MAX_LENGTH },
		area: { type: String, trim: true, maxlength: AREA_MAX_LENGTH },
		street: { type: String, trim: true, maxlength: STREET_MAX_LENGTH },
		postalCode: { type: String, trim: true, maxlength: POSTAL_CODE_MAX_LENGTH },
		isDefault: { type: Boolean, required: true, default: false },
	},
	{ _id: true, timestamps: false },
);

const customerSchema = new Schema<CustomerAttributes>(
	{
		name: { type: String, required: true, trim: true, maxlength: CUSTOMER_NAME_MAX_LENGTH },
		// Canonical E.164 (`normalizePhoneNumber`) — the customer's sign-in identity.
		// Unique: OTP sign-in and admin create upsert on it race-safely. Existing
		// databases: run scripts/migrate-customer-phones.mjs (merges duplicates)
		// before `npm run db:indexes`.
		phoneNumber: { type: String, required: true, trim: true, maxlength: PHONE_NUMBER_MAX_LENGTH, unique: true },
		city: { type: String, required: true, trim: true, maxlength: CITY_MAX_LENGTH },
		isLoyaltyMember: { type: Boolean, required: true, default: false },
		notes: { type: String, trim: true, maxlength: NOTES_MAX_LENGTH },
		addresses: { type: [addressSchema], default: [] },
		seenByAdminIds: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [] },
		userId: { type: Schema.Types.ObjectId, ref: "User" },
		phoneDigits: { type: String, trim: true, maxlength: 16 },
		wishlist: { type: [wishlistEntrySchema], default: undefined },
		anonymizedAt: { type: Date },
		isBlocked: { type: Boolean, default: false },
		blockedReason: { type: String, trim: true, maxlength: BLOCKED_REASON_MAX_LENGTH },
		blockedAt: { type: Date },
		blockedByUserId: { type: Schema.Types.ObjectId, ref: "User" },
		returnToOriginCount: { type: Number, min: 0, default: 0 },
	},
	{ timestamps: true },
);

customerSchema.index({ name: 1 });
// Admin phone search (equality on normalized digits); sparse until backfilled.
customerSchema.index({ phoneDigits: 1 }, { sparse: true });

customerSchema.pre<HydratedDocument<CustomerAttributes>>("validate", function customerPhoneDigits() {
	this.phoneDigits = phoneFingerprint(this.phoneNumber) ?? undefined;
});

// OTP upserts / admin edits write `phoneNumber` through query updates.
customerSchema.pre(["updateOne", "updateMany", "findOneAndUpdate"], function customerPhoneDigitsOnUpdate() {
	const update = this.getUpdate() as Record<string, unknown> | null;
	const change = phoneDigitsForUpdate(update);
	if (!change || !update) {
		return;
	}
	if (!change.digits) {
		this.setUpdate({ ...update, $unset: { ...((update.$unset as Record<string, unknown>) ?? {}), phoneDigits: "" } });
		return;
	}
	const bucket = { ...((update[change.operator] as Record<string, unknown>) ?? {}), phoneDigits: change.digits };
	this.setUpdate({ ...update, [change.operator]: bucket });
});
customerSchema.index({ createdAt: -1 });

export const Customer: Model<CustomerAttributes> = (mongoose.models.Customer as Model<CustomerAttributes>) ?? mongoose.model<CustomerAttributes>("Customer", customerSchema);
