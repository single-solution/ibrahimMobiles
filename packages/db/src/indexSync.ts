import type { Model } from "mongoose";

type IndexSpecification = Parameters<Model<unknown>["collection"]["createIndex"]>[0];

/**
 * Deliberate index management for production (`autoIndex` is off there).
 * Used by `scripts/sync-indexes.mjs`; the planner is pure so it is unit-tested
 * without a database.
 *
 * Safety rules:
 *  - Indexes the schema declares but the DB lacks are created.
 *  - A DB index whose key pattern matches a schema index but whose options
 *    differ (e.g. `phoneNumber_1` becoming unique) is *replaced*: dropped and
 *    re-created. If the re-create fails (e.g. duplicates block a unique
 *    build) the original index is restored from its spec.
 *  - DB indexes the schema does not declare ("extra") are only dropped with
 *    `--drop-extra` — except names in `knownObsolete`, which are legacy
 *    indexes this codebase replaced on purpose (dropped after their
 *    replacement exists).
 */

export type IndexKeys = Record<string, number | string>;
export type IndexOptions = Record<string, unknown>;

export interface DbIndexSpec {
	name: string;
	key: IndexKeys;
	[option: string]: unknown;
}

export interface SchemaIndexToCreate {
	keys: IndexKeys;
	options: IndexOptions;
}

export interface IndexSyncPlan {
	create: SchemaIndexToCreate[];
	replace: Array<{ current: DbIndexSpec; next: SchemaIndexToCreate }>;
	dropObsolete: string[];
	dropExtra: string[];
	keepExtra: string[];
}

export interface PlanIndexSyncInput {
	dbIndexes: DbIndexSpec[];
	/** `Model.diffIndexes().toDrop` — DB index names with no identical schema index. */
	toDrop: string[];
	/** `Model.diffIndexes({ indexOptionsToCreate: true }).toCreate`. */
	toCreate: SchemaIndexToCreate[];
	allowDropExtra: boolean;
	knownObsolete?: readonly string[];
}

/** Stable key-pattern identity: field order matters in MongoDB indexes. */
export function indexKeySignature(keys: IndexKeys): string {
	return JSON.stringify(Object.entries(keys).map(([field, direction]) => [field, String(direction)]));
}

export function planIndexSync(input: PlanIndexSyncInput): IndexSyncPlan {
	const knownObsolete = new Set(input.knownObsolete ?? []);
	const dbByName = new Map(input.dbIndexes.map((index) => [index.name, index]));
	const dropCandidates = input.toDrop.map((name) => dbByName.get(name)).filter((index): index is DbIndexSpec => Boolean(index));

	const plan: IndexSyncPlan = { create: [], replace: [], dropObsolete: [], dropExtra: [], keepExtra: [] };
	const replacedNames = new Set<string>();

	for (const next of input.toCreate) {
		const signature = indexKeySignature(next.keys);
		const current = dropCandidates.find((index) => !replacedNames.has(index.name) && indexKeySignature(index.key) === signature && !knownObsolete.has(index.name));
		if (current) {
			replacedNames.add(current.name);
			plan.replace.push({ current, next });
		} else {
			plan.create.push(next);
		}
	}

	for (const index of dropCandidates) {
		if (replacedNames.has(index.name)) {
			continue;
		}
		if (knownObsolete.has(index.name)) {
			plan.dropObsolete.push(index.name);
		} else if (input.allowDropExtra) {
			plan.dropExtra.push(index.name);
		} else {
			plan.keepExtra.push(index.name);
		}
	}

	return plan;
}

/** Rebuild `createIndex` options from a `listIndexes()` spec (for rollback). */
export function dbIndexSpecToOptions(spec: DbIndexSpec): IndexOptions {
	const { key: _key, v: _v, ns: _ns, ...options } = spec;
	return options;
}

export function describeIndex(keys: IndexKeys, options: IndexOptions = {}): string {
	const flags = ["unique", "sparse", "expireAfterSeconds", "partialFilterExpression"]
		.filter((option) => options[option] !== undefined)
		.map((option) => `${option}=${JSON.stringify(options[option])}`);
	return `${JSON.stringify(keys)}${flags.length > 0 ? ` (${flags.join(", ")})` : ""}`;
}

export interface SyncModelIndexesOptions {
	dryRun: boolean;
	allowDropExtra: boolean;
	knownObsolete?: readonly string[];
	log: (line: string) => void;
}

export interface SyncModelIndexesResult {
	plan: IndexSyncPlan;
	failures: string[];
}

function isNamespaceNotFound(error: unknown): boolean {
	return (error as { codeName?: string } | null)?.codeName === "NamespaceNotFound";
}

/** Diff (and unless `dryRun`, apply) one model's indexes. */
export async function syncModelIndexes(model: Model<unknown>, options: SyncModelIndexesOptions): Promise<SyncModelIndexesResult> {
	const dbIndexes = (await model.listIndexes().catch((error: unknown) => {
		if (isNamespaceNotFound(error)) {
			return [];
		}
		throw error;
	})) as DbIndexSpec[];
	const diff = await model.diffIndexes({ indexOptionsToCreate: true });
	const toCreate = (diff.toCreate as unknown as Array<[IndexKeys, IndexOptions]>).map(([keys, indexOptions]) => ({ keys, options: indexOptions ?? {} }));
	const plan = planIndexSync({ dbIndexes, toDrop: diff.toDrop, toCreate, allowDropExtra: options.allowDropExtra, knownObsolete: options.knownObsolete });
	const failures: string[] = [];
	const collection = model.collection;
	const prefix = options.dryRun ? "[dry-run] would " : "";
	const label = `${model.modelName} (${collection.collectionName})`;

	if (plan.create.length === 0 && plan.replace.length === 0 && plan.dropObsolete.length === 0 && plan.dropExtra.length === 0 && plan.keepExtra.length === 0) {
		options.log(`= ${label}: in sync (${dbIndexes.length} indexes)`);
		return { plan, failures };
	}

	for (const index of plan.create) {
		options.log(`+ ${label}: ${prefix}create ${describeIndex(index.keys, index.options)}`);
		if (!options.dryRun) {
			try {
				await collection.createIndex(index.keys as IndexSpecification, index.options);
			} catch (error) {
				failures.push(`${label}: create ${describeIndex(index.keys, index.options)} failed: ${(error as Error).message}`);
			}
		}
	}

	for (const { current, next } of plan.replace) {
		options.log(`~ ${label}: ${prefix}replace ${current.name} → ${describeIndex(next.keys, next.options)}`);
		if (options.dryRun) {
			continue;
		}
		await collection.dropIndex(current.name);
		try {
			await collection.createIndex(next.keys as IndexSpecification, next.options);
		} catch (error) {
			failures.push(`${label}: replace ${current.name} failed (${(error as Error).message}) — original index restored`);
			await collection.createIndex(current.key as IndexSpecification, dbIndexSpecToOptions(current));
		}
	}

	for (const name of plan.dropObsolete) {
		options.log(`- ${label}: ${prefix}drop obsolete ${name}`);
		if (!options.dryRun) {
			await collection.dropIndex(name);
		}
	}

	for (const name of plan.dropExtra) {
		options.log(`- ${label}: ${prefix}drop extra ${name}`);
		if (!options.dryRun) {
			await collection.dropIndex(name);
		}
	}

	for (const name of plan.keepExtra) {
		options.log(`! ${label}: keeping ${name} (not in schema — pass --drop-extra to remove)`);
	}

	return { plan, failures };
}
