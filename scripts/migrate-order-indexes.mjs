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
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";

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
/** Same prefix rule as packages/db/src/orderNumber.ts (`ORDER_NUMBER_PREFIX`, default IM). */
const configuredPrefix = process.env.ORDER_NUMBER_PREFIX?.trim().toUpperCase();
const ORDER_NUMBER_PREFIX = configuredPrefix && /^[A-Z0-9]{1,8}$/.test(configuredPrefix) ? configuredPrefix : "IM";
const ORDER_NUMBER_PATTERN = new RegExp(`^${ORDER_NUMBER_PREFIX}-(\\d{4})-(\\d+)$`);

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
	const counters = db.collection("counters");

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

	const maxByYear = new Map();
	for await (const row of orders.find({ orderNumber: { $regex: `^${ORDER_NUMBER_PREFIX}-\\d{4}-` } }, { projection: { orderNumber: 1 } })) {
		const match = ORDER_NUMBER_PATTERN.exec(row.orderNumber ?? "");
		if (!match) {
			continue;
		}
		const year = match[1];
		const sequence = Number.parseInt(match[2], 10);
		if (Number.isFinite(sequence) && sequence > (maxByYear.get(year) ?? 0)) {
			maxByYear.set(year, sequence);
		}
	}
	for (const [year, maxSequence] of [...maxByYear.entries()].sort()) {
		const id = `orderNumber:${year}`;
		console.log(`${isDryRun ? "[dry-run] would seed" : "~ seeding"} counters.${id} >= ${maxSequence}`);
		if (!isDryRun) {
			await counters.updateOne({ _id: id }, { $max: { seq: maxSequence } }, { upsert: true });
		}
	}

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
