import mongoose, { Schema, type Model } from "mongoose";

/**
 * One fixed-window rate-limit counter (`rl:<scope>:<key>:<windowIndex>`),
 * backing the shared limiter when no Redis REST store is configured.
 *
 * Bumped with an atomic `findOneAndUpdate` upsert + `$inc`, so concurrent
 * instances always agree on the count. A TTL index on `expiresAt` (the end of
 * the window) lets MongoDB purge finished windows on its own; the TTL
 * monitor runs about once a minute, which is fine because an expired window's
 * id is never reused.
 */
export interface RateLimitBucketAttributes {
	_id: string;
	count: number;
	expiresAt: Date;
}

const rateLimitBucketSchema = new Schema<RateLimitBucketAttributes>(
	{
		_id: { type: String, required: true },
		count: { type: Number, required: true, default: 0 },
		expiresAt: { type: Date, required: true },
	},
	{ timestamps: false, versionKey: false },
);

rateLimitBucketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimitBucket: Model<RateLimitBucketAttributes> =
	(mongoose.models.RateLimitBucket as Model<RateLimitBucketAttributes>) ?? mongoose.model<RateLimitBucketAttributes>("RateLimitBucket", rateLimitBucketSchema);
