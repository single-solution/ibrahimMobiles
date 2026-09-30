/**
 * One-off chat history migration: embedded `inquiries.messages` →
 * `inquirymessages` collection (audit A17 — 16 MB document risk and full-doc
 * loads on every poll).
 *
 *   node scripts/migrate-inquiry-messages.mjs --dry-run         # report only
 *   node scripts/migrate-inquiry-messages.mjs                   # migrate + clear embedded
 *   node scripts/migrate-inquiry-messages.mjs --keep-embedded   # migrate, keep the embedded copy
 *   node scripts/migrate-inquiry-messages.mjs --batch=200       # threads per batch (default 100)
 *
 * 1. Ensures the `inquirymessages` timeline index `{ inquiryId, createdAt, _id }`
 *    exists (autoIndex is off in production).
 * 2. Walks every inquiry that still embeds messages, in `_id` order, in
 *    batches. Per thread: upserts each embedded message into
 *    `inquirymessages` by its ORIGINAL subdocument `_id` (`$setOnInsert`, so
 *    re-runs are idempotent and client-held message ids stay valid), counts
 *    the thread's collection messages, then sets `messageCount`,
 *    `messagesMigratedAt` and `messages: []` — the clear only happens after
 *    the inserts succeeded and only while the embedded array still has the
 *    length that was copied (a message pushed concurrently is never lost;
 *    that thread is reported and picked up by the next run).
 * 3. Stamps `messagesMigratedAt` on threads that have no embedded messages.
 *
 * Safe to run while the apps serve traffic: the apps read-merge embedded +
 * collection messages for any thread not fully migrated, and migrate a thread
 * lazily on its next message (packages/db/src/inquiryMessages.ts).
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
const keepEmbedded = process.argv.includes("--keep-embedded");
const batchArg = process.argv.find((argument) => argument.startsWith("--batch="));
const BATCH_SIZE = Math.max(1, Number.parseInt(batchArg?.slice("--batch=".length) ?? "100", 10) || 100);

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

/** Same name Mongoose derives for `{ inquiryId: 1, createdAt: 1, _id: 1 }`. */
const TIMELINE_INDEX = "inquiryId_1_createdAt_1__id_1";

async function ensureTimelineIndex(messages) {
	const existing = await messages.indexes().catch((error) => {
		// NamespaceNotFound: the collection does not exist yet.
		if (error?.code === 26) {
			return [];
		}
		throw error;
	});
	if (existing.some((index) => index.name === TIMELINE_INDEX)) {
		console.log(`= ${TIMELINE_INDEX} already exists`);
		return;
	}
	console.log(`${isDryRun ? "[dry-run] would create" : "+ creating"} ${TIMELINE_INDEX}`);
	if (!isDryRun) {
		await messages.createIndex({ inquiryId: 1, createdAt: 1, _id: 1 }, { name: TIMELINE_INDEX });
	}
}

async function migrateThread(inquiries, messages, thread, stats) {
	const embedded = Array.isArray(thread.messages) ? thread.messages : [];
	stats.threads += 1;
	stats.embeddedMessages += embedded.length;
	if (isDryRun) {
		return;
	}

	const operations = embedded.map((message) => {
		const { _id, ...rest } = message;
		return {
			updateOne: {
				filter: { _id: _id ?? new mongoose.Types.ObjectId() },
				update: { $setOnInsert: { ...rest, inquiryId: thread._id } },
				upsert: true,
			},
		};
	});
	if (operations.length > 0) {
		const result = await messages.bulkWrite(operations, { ordered: false });
		stats.inserted += result.upsertedCount ?? 0;
		stats.alreadyPresent += embedded.length - (result.upsertedCount ?? 0);
	}

	const messageCount = await messages.countDocuments({ inquiryId: thread._id });
	const set = { messageCount, messagesMigratedAt: thread.messagesMigratedAt ?? new Date() };
	if (keepEmbedded) {
		await inquiries.updateOne({ _id: thread._id }, { $set: set });
		stats.migrated += 1;
		return;
	}
	const cleared = await inquiries.updateOne({ _id: thread._id, messages: { $size: embedded.length } }, { $set: { ...set, messages: [] } });
	if (cleared.matchedCount > 0) {
		stats.migrated += 1;
	} else {
		stats.changedDuringRun.push(String(thread._id));
	}
}

async function main() {
	await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
	const db = mongoose.connection.db;
	const inquiries = db.collection("inquiries");
	const messages = db.collection("inquirymessages");

	await ensureTimelineIndex(messages);

	const stats = { threads: 0, embeddedMessages: 0, inserted: 0, alreadyPresent: 0, migrated: 0, changedDuringRun: [] };
	// Walk by `_id` rather than a long-lived cursor: cleared threads drop out of
	// the filter, and a dry run (nothing cleared) still terminates.
	let lastId = null;
	for (;;) {
		const filter = { "messages.0": { $exists: true }, ...(lastId ? { _id: { $gt: lastId } } : {}) };
		const batch = await inquiries
			.find(filter, { projection: { messages: 1, messagesMigratedAt: 1 } })
			.sort({ _id: 1 })
			.limit(BATCH_SIZE)
			.toArray();
		if (batch.length === 0) {
			break;
		}
		for (const thread of batch) {
			await migrateThread(inquiries, messages, thread, stats);
		}
		lastId = batch[batch.length - 1]._id;
		console.log(`… ${stats.threads} threads / ${stats.embeddedMessages} embedded messages processed`);
	}

	const emptyLegacyFilter = { messagesMigratedAt: { $exists: false }, "messages.0": { $exists: false } };
	const emptyLegacy = await inquiries.countDocuments(emptyLegacyFilter);
	if (!isDryRun && emptyLegacy > 0) {
		await inquiries.updateMany(emptyLegacyFilter, { $set: { messagesMigratedAt: new Date() } });
	}

	console.log("");
	console.log(isDryRun ? "Dry run — no changes written." : "Inquiry message migration complete.");
	console.log(`  threads with embedded messages: ${stats.threads}`);
	console.log(`  embedded messages:              ${stats.embeddedMessages}`);
	if (!isDryRun) {
		console.log(`  inserted into inquirymessages:  ${stats.inserted}`);
		console.log(`  already present (re-run):       ${stats.alreadyPresent}`);
		console.log(`  threads migrated:               ${stats.migrated}${keepEmbedded ? " (embedded copy kept)" : ""}`);
	}
	console.log(`  empty threads ${isDryRun ? "to stamp" : "stamped"}:           ${emptyLegacy}`);
	if (stats.changedDuringRun.length > 0) {
		console.log(`  changed during run (re-run to finish): ${stats.changedDuringRun.length} — ${stats.changedDuringRun.slice(0, 10).join(", ")}`);
		process.exitCode = 3;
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
