import { describe, expect, it, vi } from "vitest";

import { createMongoRateLimitStore, type RateLimitBucketModel } from "./rateLimitStore";

/** Chainable stand-in for a Mongoose query: `.maxTimeMS().lean()` → result. */
function query<T>(result: T | Error) {
	const settle = () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result));
	const chain = {
		maxTimeMS: vi.fn(() => chain),
		lean: vi.fn(() => settle()),
		then: (resolve: (value: T) => unknown, reject: (reason: unknown) => unknown) => settle().then(resolve, reject),
	};
	return chain;
}

function mockModel(counts: number[] = [1]) {
	let call = 0;
	const findOneAndUpdate = vi.fn(() => query({ count: counts[Math.min(call++, counts.length - 1)] }));
	const deleteOne = vi.fn(() => query({ deletedCount: 1 }));
	const createIndexes = vi.fn(() => Promise.resolve());
	return { findOneAndUpdate, deleteOne, createIndexes };
}

function storeWith(model: ReturnType<typeof mockModel>, connect = vi.fn(() => Promise.resolve())) {
	return { store: createMongoRateLimitStore({ model: model as unknown as RateLimitBucketModel, connect }), connect };
}

describe("createMongoRateLimitStore", () => {
	it("increments with an atomic upsert and returns the new count", async () => {
		const model = mockModel([1, 2]);
		const { store, connect } = storeWith(model);
		const expiresAt = new Date("2026-09-30T12:01:00Z");

		expect(await store.increment("rl:login:ip:1", expiresAt)).toBe(1);
		expect(await store.increment("rl:login:ip:1", expiresAt)).toBe(2);

		expect(connect).toHaveBeenCalledTimes(2);
		expect(model.findOneAndUpdate).toHaveBeenCalledWith(
			{ _id: "rl:login:ip:1" },
			{ $inc: { count: 1 }, $setOnInsert: { expiresAt } },
			expect.objectContaining({ upsert: true, returnDocument: "after" }),
		);
	});

	it("ensures the TTL index once per store, retrying after a failure", async () => {
		const model = mockModel();
		model.createIndexes.mockRejectedValueOnce(new Error("not primary"));
		const { store } = storeWith(model);

		await expect(store.increment("a", new Date())).rejects.toThrow("not primary");
		await store.increment("a", new Date());
		await store.increment("a", new Date());
		expect(model.createIndexes).toHaveBeenCalledTimes(2);
	});

	it("throws when the upsert returns no document (limiter then fails open)", async () => {
		const model = mockModel();
		model.findOneAndUpdate.mockReturnValueOnce(query(null) as never);
		const { store } = storeWith(model);
		await expect(store.increment("a", new Date())).rejects.toThrow();
	});

	it("propagates connection errors", async () => {
		const { store } = storeWith(
			mockModel(),
			vi.fn(() => Promise.reject(new Error("MONGODB_URI environment variable is not set"))),
		);
		await expect(store.increment("a", new Date())).rejects.toThrow("MONGODB_URI");
	});

	it("clear deletes the bucket by id", async () => {
		const model = mockModel();
		const { store } = storeWith(model);
		await store.clear("rl:login:ip:1");
		expect(model.deleteOne).toHaveBeenCalledWith({ _id: "rl:login:ip:1" });
	});

	it("identifies itself for logs", () => {
		expect(storeWith(mockModel()).store.name).toBe("mongodb");
	});
});
