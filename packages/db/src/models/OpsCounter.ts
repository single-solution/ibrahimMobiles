import mongoose, { Schema, type Model } from "mongoose";

/**
 * Tiny per-day operational counters (`<name>:<YYYY-MM-DD>` in the store time
 * zone), e.g. `otp.sent` / `otp.failed` for the daily health digest. One
 * atomic `$inc` upsert per event; rows expire after ~40 days.
 */
export interface OpsCounterAttributes {
	_id: string;
	name: string;
	day: string;
	count: number;
	expiresAt: Date;
}

const opsCounterSchema = new Schema<OpsCounterAttributes>(
	{
		_id: { type: String, required: true },
		name: { type: String, required: true },
		day: { type: String, required: true },
		count: { type: Number, required: true, default: 0 },
		expiresAt: { type: Date, required: true },
	},
	{ timestamps: false, versionKey: false },
);

opsCounterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
opsCounterSchema.index({ name: 1, day: -1 });

export const OpsCounter: Model<OpsCounterAttributes> =
	(mongoose.models.OpsCounter as Model<OpsCounterAttributes>) ?? mongoose.model<OpsCounterAttributes>("OpsCounter", opsCounterSchema);
