/**
 * Loyalty points expiry job — run daily by `/api/cron/loyalty-expiry`.
 *
 * When `loyaltyPointsExpiryMonths` > 0, points still unspent in lots credited
 * more than that many months ago are debited with one `expire` ledger entry
 * per account. The lot maths (FIFO, sign conventions, idempotency) lives in
 * `@store/shared` `computeLoyaltyExpiry`.
 *
 * The `expire` entry stores a POSITIVE amount — the same debit convention as
 * checkout `redeem` entries; `loyaltyTransactionDelta` reads it as negative.
 *
 * Concurrency: each debit is an optimistic conditional update matching the
 * balance AND transaction count that were read, so a checkout redemption or
 * order transition landing mid-run makes the update miss; the account is then
 * re-read and recomputed (a few attempts), never double-debited.
 */

import { computeLoyaltyExpiry, formatStoreDate, logger, loyaltyExpiryScanCutoff, type LoyaltyLedgerEntry } from "@store/shared";
import type { Types } from "mongoose";

import { LoyaltyAccount } from "./models";
import { getStoreSettings } from "./storeSettings";

const DEFAULT_BATCH_SIZE = 200;
const MAX_UPDATE_ATTEMPTS = 3;
/** Stop scanning before a serverless invocation's budget runs out; the next run continues. */
const DEFAULT_TIME_BUDGET_MS = 45_000;

export interface ExpireLoyaltyPointsResult {
	skipped: boolean;
	accountsScanned: number;
	accountsExpired: number;
	pointsExpired: number;
	failed: number;
	/** True when the time budget ended the scan early. */
	truncated: boolean;
}

interface AccountSnapshot {
	_id: Types.ObjectId;
	balance: number;
	transactions: LoyaltyLedgerEntry[];
}

type ApplyOutcome = "expired" | "nothing" | "failed";

async function applyExpiry(account: AccountSnapshot, months: number, now: Date, result: ExpireLoyaltyPointsResult): Promise<ApplyOutcome> {
	let snapshot: AccountSnapshot | null = account;
	for (let attempt = 0; attempt < MAX_UPDATE_ATTEMPTS && snapshot; attempt += 1) {
		const transactions = snapshot.transactions ?? [];
		const { expiredPoints, newestExpiredCreditAt } = computeLoyaltyExpiry(transactions, months, now, snapshot.balance);
		if (expiredPoints <= 0) {
			return "nothing";
		}
		const earnedBefore = newestExpiredCreditAt ?? now;
		const update = await LoyaltyAccount.updateOne(
			{ _id: snapshot._id, balance: snapshot.balance, transactions: { $size: transactions.length } },
			{
				$inc: { balance: -expiredPoints },
				$push: {
					transactions: {
						kind: "expire",
						amount: expiredPoints,
						occurredAt: now,
						reason: `Points expired (earned on or before ${formatStoreDate(earnedBefore, { day: "numeric", month: "short", year: "numeric" })})`,
					},
				},
			},
		);
		if (update.modifiedCount === 1) {
			result.pointsExpired += expiredPoints;
			return "expired";
		}
		// Lost a race with a checkout / transition — re-read and recompute.
		snapshot = await LoyaltyAccount.findById(snapshot._id).select("balance transactions").lean<AccountSnapshot>();
	}
	return snapshot ? "failed" : "nothing";
}

/** Debit expired loyalty points. Safe to run repeatedly or concurrently. */
export async function expireLoyaltyPoints(options: { now?: Date; batchSize?: number; timeBudgetMs?: number } = {}): Promise<ExpireLoyaltyPointsResult> {
	const now = options.now ?? new Date();
	const result: ExpireLoyaltyPointsResult = { skipped: false, accountsScanned: 0, accountsExpired: 0, pointsExpired: 0, failed: 0, truncated: false };

	const settings = await getStoreSettings();
	const months = Math.floor(Number(settings.loyaltyPointsExpiryMonths) || 0);
	if (months <= 0) {
		return { ...result, skipped: true };
	}

	const cutoff = loyaltyExpiryScanCutoff(now, months);
	const startedAt = Date.now();
	const budgetMs = options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS;
	const cursor = LoyaltyAccount.find({ balance: { $gt: 0 }, "transactions.occurredAt": { $lte: cutoff } })
		.select("balance transactions")
		.sort({ _id: 1 })
		.batchSize(options.batchSize ?? DEFAULT_BATCH_SIZE)
		.lean<AccountSnapshot[]>()
		.cursor();

	try {
		for await (const account of cursor as AsyncIterable<AccountSnapshot>) {
			if (Date.now() - startedAt > budgetMs) {
				result.truncated = true;
				break;
			}
			result.accountsScanned += 1;
			try {
				const outcome = await applyExpiry(account, months, now, result);
				if (outcome === "expired") {
					result.accountsExpired += 1;
				} else if (outcome === "failed") {
					result.failed += 1;
					logger.warn({ accountId: String(account._id) }, "loyalty-expiry: gave up after concurrent updates");
				}
			} catch (error) {
				result.failed += 1;
				logger.error({ error, accountId: String(account._id) }, "loyalty-expiry: failed to expire account points");
			}
		}
	} finally {
		await cursor.close().catch(() => undefined);
	}

	return result;
}
