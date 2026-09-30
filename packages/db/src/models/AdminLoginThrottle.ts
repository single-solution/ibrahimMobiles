import mongoose, { Schema, type Model } from "mongoose";

/**
 * Per-email admin sign-in failure counter (progressive lockout, see
 * `@store/shared` `loginLockout.ts`). `_id` is a SHA-256 of the normalised
 * email so arbitrary attempted addresses are never stored in clear. Rows
 * expire a day after the last failure (TTL on `expiresAt`).
 */
export interface AdminLoginThrottleAttributes {
	_id: string;
	failures: number;
	lastFailureAt: Date;
	lockedUntil?: Date;
	expiresAt: Date;
}

const adminLoginThrottleSchema = new Schema<AdminLoginThrottleAttributes>(
	{
		_id: { type: String, required: true },
		failures: { type: Number, required: true, default: 0, min: 0 },
		lastFailureAt: { type: Date, required: true },
		lockedUntil: { type: Date },
		expiresAt: { type: Date, required: true },
	},
	{ timestamps: false, versionKey: false },
);

adminLoginThrottleSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AdminLoginThrottle: Model<AdminLoginThrottleAttributes> =
	(mongoose.models.AdminLoginThrottle as Model<AdminLoginThrottleAttributes>) ?? mongoose.model<AdminLoginThrottleAttributes>("AdminLoginThrottle", adminLoginThrottleSchema);
