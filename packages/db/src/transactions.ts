/**
 * Multi-document transaction helper with a standalone-mongod fallback.
 *
 * Production runs on an Atlas replica set, so `work` normally executes inside
 * a transaction (retried by the driver on transient errors such as write
 * conflicts — `work` must therefore be safe to re-run). Local development
 * against a standalone `mongod` can't start transactions; there `work` is
 * called once with `session === undefined` and must compensate its own
 * partial writes on failure.
 */

import mongoose, { type ClientSession } from "mongoose";

import { logger } from "@store/shared";

import { connectDB } from "./connection";
import { isTransactionUnsupportedError } from "./mongoErrors";

export async function withOptionalTransaction<T>(work: (session: ClientSession | undefined) => Promise<T>): Promise<T> {
	await connectDB();

	const session = await mongoose.startSession();
	try {
		let result: { value: T } | null = null;
		await session.withTransaction(async () => {
			result = null;
			result = { value: await work(session) };
		});
		if (!result) {
			throw new Error("Transaction completed without a result.");
		}
		return (result as { value: T }).value;
	} catch (error) {
		if (!isTransactionUnsupportedError(error)) {
			throw error;
		}
		logger.warn("MongoDB transactions unavailable (standalone server?) — running without a transaction");
		return work(undefined);
	} finally {
		await session.endSession().catch(() => undefined);
	}
}
