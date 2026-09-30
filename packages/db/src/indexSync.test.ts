import { describe, expect, it } from "vitest";

import { dbIndexSpecToOptions, indexKeySignature, planIndexSync, type DbIndexSpec } from "./indexSync";

const dbIndexes: DbIndexSpec[] = [
	{ name: "_id_", key: { _id: 1 }, v: 2 },
	{ name: "phoneNumber_1", key: { phoneNumber: 1 }, v: 2 },
	{ name: "legacy_1", key: { legacy: 1 }, v: 2 },
	{ name: "idempotencyKey_1", key: { idempotencyKey: 1 }, unique: true, v: 2 },
];

describe("planIndexSync", () => {
	it("creates missing, replaces changed options, keeps extras without --drop-extra", () => {
		const plan = planIndexSync({
			dbIndexes,
			toDrop: ["phoneNumber_1", "legacy_1", "idempotencyKey_1"],
			toCreate: [
				{ keys: { phoneNumber: 1 }, options: { unique: true } },
				{ keys: { createdAt: -1 }, options: {} },
			],
			allowDropExtra: false,
			knownObsolete: ["idempotencyKey_1"],
		});
		expect(plan.replace).toHaveLength(1);
		expect(plan.replace[0]?.current.name).toBe("phoneNumber_1");
		expect(plan.create).toEqual([{ keys: { createdAt: -1 }, options: {} }]);
		expect(plan.dropObsolete).toEqual(["idempotencyKey_1"]);
		expect(plan.keepExtra).toEqual(["legacy_1"]);
		expect(plan.dropExtra).toEqual([]);
	});

	it("drops extras only when allowed", () => {
		const plan = planIndexSync({ dbIndexes, toDrop: ["legacy_1"], toCreate: [], allowDropExtra: true });
		expect(plan.dropExtra).toEqual(["legacy_1"]);
		expect(plan.keepExtra).toEqual([]);
	});

	it("treats field order as significant", () => {
		expect(indexKeySignature({ a: 1, b: -1 })).not.toBe(indexKeySignature({ b: -1, a: 1 }));
	});

	it("rebuilds createIndex options from a listIndexes spec", () => {
		expect(dbIndexSpecToOptions({ name: "x_1", key: { x: 1 }, v: 2, unique: true })).toEqual({ name: "x_1", unique: true });
	});
});
