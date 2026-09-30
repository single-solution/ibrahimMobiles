#!/usr/bin/env node
/**
 * Backfill `products.minPriceRupees` / `maxPriceRupees` (min / max over all
 * variant prices) for the indexed storefront price sort. New writes keep the
 * fields current via Product schema middleware (packages/db/src/productPriceSummary.ts).
 *
 *   node scripts/backfill-product-price-summary.mjs --dry-run
 *   node scripts/backfill-product-price-summary.mjs
 *
 * Idempotent — safe to re-run at any time (one aggregation-pipeline update).
 * Reads MONGODB_URI from the environment, falling back to ../.env.local.
 */
import mongoose from "mongoose";

import { hasFlag, requireMongoUri } from "./lib/scriptEnv.mjs";

const isDryRun = hasFlag("dry-run");

async function main() {
	await mongoose.connect(requireMongoUri(), { autoIndex: false });
	const products = mongoose.connection.db.collection("products");
	const stale = {
		$expr: {
			$or: [
				{ $ne: [{ $ifNull: ["$minPriceRupees", null] }, { $min: "$variants.priceRupees" }] },
				{ $ne: [{ $ifNull: ["$maxPriceRupees", null] }, { $max: "$variants.priceRupees" }] },
			],
		},
	};
	const total = await products.countDocuments({});
	const staleCount = await products.countDocuments(stale);
	console.log(`${staleCount} of ${total} products need a price summary update.`);
	if (isDryRun || staleCount === 0) {
		console.log(isDryRun ? "Dry run complete — no changes written." : "Nothing to do.");
		return;
	}
	const result = await products.updateMany(stale, [{ $set: { minPriceRupees: { $min: "$variants.priceRupees" }, maxPriceRupees: { $max: "$variants.priceRupees" } } }]);
	console.log(`Updated ${result.modifiedCount} products.`);
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await mongoose.disconnect();
	});
