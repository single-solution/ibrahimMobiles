/**
 * MongoDB-backed shared store for `@store/shared`'s rate limiter.
 *
 * Registered from each app's `instrumentation.ts` via `setRateLimitStore()`,
 * so rate limits are shared across instances on any host without Redis. The
 * limiter wraps every call in a timeout and falls back to memory on error,
 * so this module may throw freely.
 */

import type { RateLimitStore } from "@store/shared";

import { connectDB } from "./connection";
import { RateLimitBucket, type RateLimitBucketAttributes } from "./models/RateLimitBucket";

/** Server-side cap on each counter query, below the limiter's own timeout. */
const RATE_LIMIT_QUERY_MAX_TIME_MS = 1000;

/** The subset of the Mongoose model the store needs — mockable in tests. */
export interface RateLimitBucketModel {
	findOneAndUpdate: (typeof RateLimitBucket)["findOneAndUpdate"];
	deleteOne: (typeof RateLimitBucket)["deleteOne"];
	createIndexes: (typeof RateLimitBucket)["createIndexes"];
}

export interface MongoRateLimitStoreOptions {
	model?: RateLimitBucketModel;
	/** Ensure a connection before each call (default: `connectDB`). */
	connect?: () => Promise<unknown>;
}

export function createMongoRateLimitStore(options: MongoRateLimitStoreOptions = {}): RateLimitStore {
	const model = options.model ?? RateLimitBucket;
	const connect = options.connect ?? connectDB;
	let indexesEnsured: Promise<unknown> | null = null;

	async function ready(): Promise<void> {
		await connect();
		// `autoIndex` is off in production, so create the TTL index once per
		// instance (idempotent). A failure is retried on the next call.
		indexesEnsured ??= model.createIndexes().catch((error: unknown) => {
			indexesEnsured = null;
			throw error;
		});
		await indexesEnsured;
	}

	return {
		name: "mongodb",
		async increment(bucketId, expiresAt) {
			await ready();
			const bucket = await model
				.findOneAndUpdate({ _id: bucketId }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, returnDocument: "after", projection: { count: 1 } })
				.maxTimeMS(RATE_LIMIT_QUERY_MAX_TIME_MS)
				.lean<Pick<RateLimitBucketAttributes, "count">>();
			if (!bucket || typeof bucket.count !== "number") {
				throw new Error("Rate limit upsert returned no document");
			}
			return bucket.count;
		},
		async clear(bucketId) {
			await ready();
			await model.deleteOne({ _id: bucketId }).maxTimeMS(RATE_LIMIT_QUERY_MAX_TIME_MS);
		},
	};
}
