#!/usr/bin/env node
/**
 * Backfill the normalized `phoneDigits` search field on orders and customers
 * (admin phone search matches the last 10 digits — see
 * packages/shared/src/phoneSearch.ts). New writes keep it current via the
 * Order / Customer schema hooks; this fills documents written before them.
 *
 *   node scripts/backfill-phone-digits.mjs --dry-run
 *   node scripts/backfill-phone-digits.mjs
 *
 * Idempotent — only documents whose stored value differs are rewritten.
 * Run `npm run db:indexes` (scripts/sync-indexes.mjs) as well so the
 * `phoneDigits_1` indexes exist (autoIndex is off in production).
 * Reads MONGODB_URI from the environment, falling back to ../.env.local.
 */
import mongoose from "mongoose";

import { hasFlag, importRepoTs, requireMongoUri } from "./lib/scriptEnv.mjs";

const isDryRun = hasFlag("dry-run");
const BATCH_SIZE = 500;

function sameDigits(current, next) {
	if (Array.isArray(next)) {
		return Array.isArray(current) && current.length === next.length && current.every((value, index) => value === next[index]);
	}
	return (current ?? null) === (next ?? null);
}

async function backfill(collection, projection, computeDigits) {
	let scanned = 0;
	let changed = 0;
	let ops = [];
	const flush = async () => {
		if (ops.length > 0 && !isDryRun) {
			await collection.bulkWrite(ops, { ordered: false });
		}
		ops = [];
	};
	for await (const doc of collection.find({}, { projection })) {
		scanned += 1;
		const next = computeDigits(doc);
		if (sameDigits(doc.phoneDigits, next)) {
			continue;
		}
		changed += 1;
		const empty = next === null || (Array.isArray(next) && next.length === 0);
		ops.push({
			updateOne: {
				filter: { _id: doc._id },
				update: empty ? { $unset: { phoneDigits: "" } } : { $set: { phoneDigits: next } },
			},
		});
		if (ops.length >= BATCH_SIZE) {
			await flush();
		}
	}
	await flush();
	return { scanned, changed };
}

async function main() {
	const { collectPhoneDigits } = await importRepoTs("packages/shared/src/phoneSearch.ts");
	const { phoneFingerprint } = await importRepoTs("packages/shared/src/phone.ts");
	await mongoose.connect(requireMongoUri(), { autoIndex: false });
	const db = mongoose.connection.db;

	const orders = await backfill(db.collection("orders"), { phoneDigits: 1, "customerSnapshot.phoneNumber": 1, "address.phoneNumber": 1 }, (doc) =>
		collectPhoneDigits([doc.customerSnapshot?.phoneNumber, doc.address?.phoneNumber]),
	);
	console.log(`orders: ${orders.changed} of ${orders.scanned} ${isDryRun ? "would be updated" : "updated"}.`);

	const customers = await backfill(db.collection("customers"), { phoneDigits: 1, phoneNumber: 1 }, (doc) => phoneFingerprint(doc.phoneNumber));
	console.log(`customers: ${customers.changed} of ${customers.scanned} ${isDryRun ? "would be updated" : "updated"}.`);

	if (isDryRun) {
		console.log("Dry run complete — no changes written.");
	}
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await mongoose.disconnect();
	});
