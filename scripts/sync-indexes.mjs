#!/usr/bin/env node
/**
 * Bring MongoDB indexes in line with the Mongoose schemas (`autoIndex` is off
 * in production, so nothing is created implicitly).
 *
 *   npm run db:indexes -- --dry-run      # print the diff per model, change nothing
 *   npm run db:indexes                   # create missing / replace changed indexes
 *   npm run db:indexes -- --drop-extra   # also drop DB indexes no schema declares
 *   npm run db:indexes -- --model=Order  # limit to one model (repeatable: --model=A,B)
 *
 * Every model is picked up dynamically: the script imports `@store/db`
 * (TypeScript, loaded through jiti) and iterates `mongoose.models`, so models
 * added later are included without editing this file.
 *
 * Safety:
 *  - Indexes present in the DB but absent from the schema are only reported
 *    unless `--drop-extra` (Atlas Search indexes are separate and never touched).
 *  - An index whose options changed (same keys, e.g. becoming unique) is
 *    dropped and re-created; if the new build fails (duplicate data) the old
 *    index is restored and the script exits non-zero. Run the matching data
 *    migration first (e.g. scripts/migrate-customer-phones.mjs for the unique
 *    customer phone).
 *  - Folds in scripts/migrate-order-indexes.mjs: the legacy global
 *    `orders.idempotencyKey_1` index is dropped once its per-customer
 *    replacement exists, and the per-year order-number counters are seeded.
 *
 * Reads MONGODB_URI from the environment, falling back to ../.env.local.
 */
import mongoose from "mongoose";

import { seedOrderNumberCounters } from "./lib/orderCounters.mjs";
import { flagValue, hasFlag, importRepoTs, importStoreDb, requireMongoUri } from "./lib/scriptEnv.mjs";

const isDryRun = hasFlag("dry-run");
const allowDropExtra = hasFlag("drop-extra");
const onlyModels = new Set(
	(flagValue("model") ?? "")
		.split(",")
		.map((name) => name.trim())
		.filter(Boolean),
);

/** Legacy indexes intentionally replaced by this codebase — safe to drop without --drop-extra. */
const KNOWN_OBSOLETE_INDEXES = {
	Order: ["idempotencyKey_1"],
};

async function main() {
	const uri = requireMongoUri();
	await importStoreDb();
	const { syncModelIndexes } = await importRepoTs("packages/db/src/indexSync.ts");

	await mongoose.connect(uri, { autoIndex: false, autoCreate: false });

	const modelNames = Object.keys(mongoose.models)
		.filter((name) => onlyModels.size === 0 || onlyModels.has(name))
		.sort();
	if (modelNames.length === 0) {
		console.error("No models matched.");
		process.exitCode = 2;
		return;
	}

	console.log(`${isDryRun ? "[dry-run] " : ""}Syncing indexes for ${modelNames.length} models${allowDropExtra ? " (dropping extra indexes)" : ""}`);
	const failures = [];
	let keptExtra = 0;
	for (const name of modelNames) {
		const model = mongoose.models[name];
		try {
			const result = await syncModelIndexes(model, {
				dryRun: isDryRun,
				allowDropExtra,
				knownObsolete: KNOWN_OBSOLETE_INDEXES[name] ?? [],
				log: (line) => console.log(line),
			});
			failures.push(...result.failures);
			keptExtra += result.plan.keepExtra.length;
		} catch (error) {
			failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	if (onlyModels.size === 0 || onlyModels.has("Order") || onlyModels.has("Counter")) {
		await seedOrderNumberCounters(mongoose.connection.db, { dryRun: isDryRun });
	}

	if (keptExtra > 0) {
		console.log(`\n${keptExtra} index(es) not declared in any schema were kept. Review them, then re-run with --drop-extra to remove.`);
	}
	if (failures.length > 0) {
		console.error("\nFailures:");
		for (const failure of failures) {
			console.error(`  ✗ ${failure}`);
		}
		process.exitCode = 1;
		return;
	}
	console.log(isDryRun ? "\nDry run complete — no changes written." : "\nIndexes in sync.");
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await mongoose.disconnect();
	});
