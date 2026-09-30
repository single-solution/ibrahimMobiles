/**
 * One-off order index / counter migration (autoIndex is off in production).
 *
 *   node scripts/migrate-order-indexes.mjs --dry-run
 *   node scripts/migrate-order-indexes.mjs
 *
 * 1. Creates the per-customer idempotency index `customerId_1_idempotencyKey_1`
 *    (unique, partial on string keys) and the reservation-expiry index
 *    `status_1_reservationExpiresAt_1`.
 * 2. Drops the old global unique `idempotencyKey_1` index (created second so
 *    there is never a window with no uniqueness guard).
 * 3. Seeds `counters.orderNumber:<year>` from the highest numeric order-number
 *    suffix per year, so the new counter-based generator never reissues a number.
 *
 * Reads MONGODB_URI from the environment, falling back to ../.env.local.
 *
 * Superseded by `npm run db:indexes` (scripts/sync-indexes.mjs), which creates
 * every schema index for every model, drops this legacy index and seeds the
 * counters too. Kept working for existing runbooks.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { seedOrderNumberCounters } from "./lib/orderCounters.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const envLocalPath = resolve(scriptDir, "../.env.local");
const isDryRun = process.argv.includes("--dry-run");

if (!process.env.MONGODB_URI && existsSync(envLocalPath)) {
	for (const line of readFileSync(envLocalPath, "utf8").split("\n")) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#") || !trimmed.startsWith("MONGODB_URI=")) {
			continue;
		}
		process.env.MONGODB_URI = trimmed.slice("MONGODB_URI=".length).trim();
		break;
	}
}

const uri = process.env.MONGODB_URI;
if (!uri) {
	console.error("MONGODB_URI is not set.");
	process.exit(1);
}

const OLD_IDEMPOTENCY_INDEX = "idempotencyKey_1";
const NEW_IDEMPOTENCY_INDEX = "customerId_1_idempotencyKey_1";
const EXPIRY_INDEX = "status_1_reservationExpiresAt_1";

async function ensureIndex(collection, existingNames, name, keys, options) {
	if (existingNames.has(name)) {
		console.log(`= ${name} already exists`);
		return;
	}
	console.log(`${isDryRun ? "[dry-run] would create" : "+ creating"} ${name}`);
	if (!isDryRun) {
		await collection.createIndex(keys, { name, ...options });
	}
}

async function main() {
	await mongoose.connect(uri);
	const db = mongoose.connection.db;
	const orders = db.collection("orders");

	const existingNames = new Set((await orders.indexes()).map((index) => index.name));

	await ensureIndex(
		orders,
		existingNames,
		NEW_IDEMPOTENCY_INDEX,
		{ customerId: 1, idempotencyKey: 1 },
		{
			unique: true,
			partialFilterExpression: { idempotencyKey: { $type: "string" } },
		},
	);
	await ensureIndex(
		orders,
		existingNames,
		EXPIRY_INDEX,
		{ status: 1, reservationExpiresAt: 1 },
		{
			partialFilterExpression: { reservationExpiresAt: { $exists: true } },
		},
	);

	if (existingNames.has(OLD_IDEMPOTENCY_INDEX)) {
		console.log(`${isDryRun ? "[dry-run] would drop" : "- dropping"} ${OLD_IDEMPOTENCY_INDEX}`);
		if (!isDryRun) {
			await orders.dropIndex(OLD_IDEMPOTENCY_INDEX);
		}
	} else {
		console.log(`= ${OLD_IDEMPOTENCY_INDEX} not present`);
	}

	await seedOrderNumberCounters(db, { dryRun: isDryRun });

	console.log(isDryRun ? "Dry run complete — no changes written." : "Order index migration complete.");
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await mongoose.disconnect();
	});
