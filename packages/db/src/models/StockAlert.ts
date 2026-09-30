import mongoose, { Schema, type Model } from "mongoose";

import { STOCK_ALERT_TYPES, type StockAlertType } from "@store/shared";

export const STOCK_ALERT_STATUSES = ["pending", "notified"] as const;
export type StockAlertStatus = (typeof STOCK_ALERT_STATUSES)[number];

/**
 * A back-in-stock / price-drop WhatsApp alert request for one variant.
 * At most one *pending* alert per phone + variant (partial unique index) —
 * subscribing again updates that alert's type / target instead. Sent once by `dispatchStockAlertsForProduct`, then TTL-deleted
 * `STOCK_ALERT_RETENTION_DAYS_AFTER_NOTIFY` days later (`expiresAt`).
 */
export interface StockAlertAttributes {
	productId: mongoose.Types.ObjectId;
	variantId: mongoose.Types.ObjectId;
	/** Canonical E.164 (`normalizePhoneNumber`). */
	phone: string;
	customerId?: mongoose.Types.ObjectId;
	type: StockAlertType;
	targetPriceRupees?: number;
	priceAtSubscribeRupees?: number;
	status: StockAlertStatus;
	notifiedAt?: Date;
	/** Random URL-safe token for the unsubscribe link. */
	token: string;
	/** TTL anchor — pending: created + max pending days; notified: notifiedAt + retention. */
	expiresAt: Date;
}

const stockAlertSchema = new Schema<StockAlertAttributes>(
	{
		productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
		variantId: { type: Schema.Types.ObjectId, required: true },
		phone: { type: String, required: true, trim: true, maxlength: 32 },
		customerId: { type: Schema.Types.ObjectId, ref: "Customer" },
		type: { type: String, enum: STOCK_ALERT_TYPES, required: true },
		targetPriceRupees: { type: Number, min: 0 },
		priceAtSubscribeRupees: { type: Number, min: 0 },
		status: { type: String, enum: STOCK_ALERT_STATUSES, required: true, default: "pending" },
		notifiedAt: { type: Date },
		token: { type: String, required: true, trim: true, maxlength: 64 },
		expiresAt: { type: Date, required: true },
	},
	{ timestamps: true },
);

stockAlertSchema.index({ variantId: 1, phone: 1 }, { unique: true, partialFilterExpression: { status: "pending" }, name: "variantId_1_phone_1_pending" });
// Dispatcher: pending alerts of a product's variants.
stockAlertSchema.index({ productId: 1, status: 1 });
stockAlertSchema.index({ token: 1 }, { unique: true });
stockAlertSchema.index({ phone: 1, status: 1 });
stockAlertSchema.index({ customerId: 1 }, { sparse: true });
stockAlertSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const StockAlert: Model<StockAlertAttributes> =
	(mongoose.models.StockAlert as Model<StockAlertAttributes>) ?? mongoose.model<StockAlertAttributes>("StockAlert", stockAlertSchema);
