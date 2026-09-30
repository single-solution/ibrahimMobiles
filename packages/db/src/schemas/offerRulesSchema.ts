import { Schema } from "mongoose";
import type { OfferCondition, OfferAction, OfferSchedule, OfferConstraints } from "@store/shared";

const MAX_PERCENTAGE_DISCOUNT = 100;

export const offerConditionSchema = new Schema<OfferCondition>(
	{
		type: {
			type: String,
			required: true,
			enum: ["products", "categories", "brands", "grades", "attributes", "price_range", "cart_total", "min_quantity", "payment_method", "group"],
		},
		operator: {
			type: String,
			required: true,
			enum: ["in", "not_in", "between", "gte", "lte", "and", "or"],
		},
		value: { type: Schema.Types.Mixed, required: true },
	},
	{ _id: false },
);

export const offerActionSchema = new Schema<OfferAction>(
	{
		type: {
			type: String,
			required: true,
			enum: ["percentage_discount", "fixed_amount_discount", "buy_x_get_y", "free_shipping"],
		},
		value: {
			type: Number,
			required: true,
			validate: {
				// Document validation only (`this` is the action subdoc); update
				// routes validate with `validateOfferActionValue` from @store/shared.
				validator(this: unknown, value: unknown) {
					const actionType = (this as Partial<OfferAction> | undefined)?.type;
					if (actionType !== "percentage_discount") {
						return true;
					}
					const numeric = Number(value);
					return Number.isFinite(numeric) && numeric > 0 && numeric <= MAX_PERCENTAGE_DISCOUNT;
				},
				message: "Percentage discount must be greater than 0 and at most 100.",
			},
		},
		target: {
			type: String,
			required: true,
			enum: ["matched_items", "cart_total"],
		},
	},
	{ _id: false },
);

export const offerScheduleSchema = new Schema<OfferSchedule>(
	{
		startDate: { type: Date },
		endDate: { type: Date },
		daysOfWeek: { type: [Number], default: undefined },
		startTime: { type: String },
		endTime: { type: String },
	},
	{ _id: false },
);

export const offerConstraintsSchema = new Schema<OfferConstraints>(
	{
		allowLoyaltyPoints: { type: Boolean, required: true, default: false },
		isStackable: { type: Boolean, required: true, default: false },
		usageLimit: { type: Number },
		usageCount: { type: Number, required: true, default: 0 },
	},
	{ _id: false },
);
