#!/usr/bin/env node
/**
 * Merge duplicate customers (same phone once normalised to E.164) so the
 * unique `customers.phoneNumber` index can be built.
 *
 *   node scripts/migrate-customer-phones.mjs --dry-run    # report the merge plan
 *   node scripts/migrate-customer-phones.mjs              # apply merges + normalise phones
 *   node scripts/migrate-customer-phones.mjs --create-index   # …then build the unique index
 *
 * Per duplicate group the oldest customer is kept. Every `customerId`
 * reference on every model (orders, reviews, returns, stock alerts, … —
 * discovered dynamically from the schemas) is re-pointed to it, loyalty
 * accounts are folded (balances summed, histories concatenated), chat threads
 * are merged (messages moved into the kept thread), profile fields are merged
 * (real name / city, addresses, notes, flags), then the duplicates are deleted
 * and the kept phone is normalised. Idempotent — re-run after any failure.
 *
 * Run order: this script → `npm run db:indexes` (or `--create-index` here).
 * Take a backup first. Reads MONGODB_URI from the environment or ../.env.local.
 */
import mongoose from "mongoose";

import { hasFlag, importRepoTs, importStoreDb, requireMongoUri } from "./lib/scriptEnv.mjs";

const isDryRun = hasFlag("dry-run");
const createIndex = hasFlag("create-index");

function maskPhone(phone) {
	return phone.length > 4 ? `${"•".repeat(phone.length - 4)}${phone.slice(-4)}` : phone;
}

async function main() {
	const uri = requireMongoUri();
	const db = await importStoreDb();
	await mongoose.connect(uri, { autoIndex: false, autoCreate: false });

	const rows = await db.Customer.find({}).select({ _id: 1, phoneNumber: 1, createdAt: 1 }).lean();
	const plan = db.planCustomerPhoneMerges(rows);
	const mergeGroups = plan.groups.filter((group) => group.mergeIds.length > 0);
	const normalizeOnly = plan.groups.filter((group) => group.mergeIds.length === 0);

	console.log(`${rows.length} customers scanned.`);
	console.log(`${mergeGroups.length} duplicate group(s) covering ${mergeGroups.reduce((sum, group) => sum + group.mergeIds.length + 1, 0)} customers.`);
	console.log(`${normalizeOnly.length} customer(s) with a non-canonical phone to normalise.`);
	if (plan.unparseable.length > 0) {
		console.log(`${plan.unparseable.length} customer(s) with an unparseable phone left untouched (e.g. anonymised placeholders).`);
	}

	for (const group of mergeGroups) {
		const referenceCounts = await Promise.all(
			[
				["orders", db.Order],
				["loyalty", db.LoyaltyAccount],
				["inquiries", db.Inquiry],
			].map(async ([label, model]) => `${label}=${await model.countDocuments({ customerId: { $in: group.mergeIds } })}`),
		);
		console.log(`  ${maskPhone(group.canonicalPhone)}: keep ${group.keepId} ← merge ${group.mergeIds.join(", ")} (${referenceCounts.join(" ")})`);
	}

	if (isDryRun) {
		console.log("\nDry run complete — no changes written.");
		return;
	}

	let failures = 0;
	for (const group of plan.groups) {
		try {
			const report = await db.applyCustomerMerge(group);
			if (group.mergeIds.length > 0) {
				console.log(`  ✓ merged into ${report.keepId}: ${JSON.stringify(report.repointed)} loyalty=${report.loyaltyMerged} threads=${report.inquiriesMerged}`);
			}
		} catch (error) {
			failures += 1;
			console.error(`  ✗ ${maskPhone(group.canonicalPhone)} (keep ${group.keepId}): ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	if (failures > 0) {
		console.error(`\n${failures} group(s) failed — fix and re-run (the script is idempotent).`);
		process.exitCode = 1;
		return;
	}

	if (createIndex) {
		const { syncModelIndexes } = await importRepoTs("packages/db/src/indexSync.ts");
		const result = await syncModelIndexes(db.Customer, { dryRun: false, allowDropExtra: false, log: (line) => console.log(line) });
		if (result.failures.length > 0) {
			for (const failure of result.failures) {
				console.error(`  ✗ ${failure}`);
			}
			process.exitCode = 1;
			return;
		}
	}

	console.log(`\nCustomer phone migration complete.${createIndex ? "" : " Next: npm run db:indexes (builds the unique phoneNumber index)."}`);
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await mongoose.disconnect();
	});
