/**
 * Customer-facing loyalty points history (account page + `GET /api/account/loyalty`).
 *
 * Always scoped by the session's `customerId`. Loads the account's embedded
 * `transactions` array once and pages it in memory — accounts are bounded
 * (a few entries per order) and the upcoming-expiry notice needs the whole
 * ledger anyway, so one indexed read beats an aggregation + a second read.
 * Staff identifiers (`recordedByUserId`) are never exposed.
 */

import { Types } from "mongoose";

import { LoyaltyAccount, connectDB, getStoreSettings, type LoyaltyTransactionKind } from "@store/db";
import { asNumber, asString, loyaltyTransactionDelta, objectIdString, toIsoDate, upcomingLoyaltyExpiry, type LoyaltyLedgerEntry } from "@store/shared";

export const LOYALTY_HISTORY_DEFAULT_LIMIT = 10;
export const LOYALTY_HISTORY_MAX_LIMIT = 50;

export interface LoyaltyHistoryItem {
	id: string;
	kind: LoyaltyTransactionKind;
	/** Signed effect on the balance (credits positive, debits negative). */
	delta: number;
	reason: string;
	orderRef?: string;
	occurredAt: string;
}

export interface LoyaltyHistoryPage {
	items: LoyaltyHistoryItem[];
	total: number;
	page: number;
	limit: number;
	/** Next points to expire, or null (also null when expiry is off). */
	expiry: { points: number; expiresAt: string } | null;
	/** Store setting — `0` means points never expire. */
	expiryMonths: number;
}

interface StoredTransaction extends LoyaltyLedgerEntry {
	_id?: Types.ObjectId;
	kind: LoyaltyTransactionKind;
	reason?: string;
	orderRef?: string;
}

/** Clamp untrusted `page` / `limit` values. */
export function clampLoyaltyHistoryQuery(page: unknown, limit: unknown): { page: number; limit: number } {
	const parsedPage = Math.floor(Number(page));
	const parsedLimit = Math.floor(Number(limit));
	return {
		page: Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
		limit: Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(parsedLimit, LOYALTY_HISTORY_MAX_LIMIT) : LOYALTY_HISTORY_DEFAULT_LIMIT,
	};
}

/** One page of the customer's points ledger, newest first. Null when they have no loyalty account. */
export async function getAccountLoyaltyHistory(customerId: string, query: { page?: unknown; limit?: unknown } = {}): Promise<LoyaltyHistoryPage | null> {
	if (!Types.ObjectId.isValid(customerId)) {
		return null;
	}
	const { page, limit } = clampLoyaltyHistoryQuery(query.page, query.limit);
	await connectDB();
	const [account, settings] = await Promise.all([
		LoyaltyAccount.findOne({ customerId: new Types.ObjectId(customerId) })
			.select("balance transactions")
			.lean<{ balance: number; transactions?: StoredTransaction[] }>(),
		getStoreSettings(),
	]);
	if (!account) {
		return null;
	}

	const transactions = account.transactions ?? [];
	const expiryMonths = Math.max(0, Math.floor(asNumber(settings.loyaltyPointsExpiryMonths)));
	const upcoming = upcomingLoyaltyExpiry(transactions, expiryMonths, new Date(), asNumber(account.balance));

	const newestFirst = transactions.map((tx, index) => ({ tx, index, time: new Date(tx.occurredAt).getTime() || 0 })).sort((a, b) => b.time - a.time || b.index - a.index);
	const start = (page - 1) * limit;
	const items = newestFirst.slice(start, start + limit).map(({ tx, index }) => ({
		id: objectIdString(tx._id) || `${customerId}:${index}`,
		kind: tx.kind,
		delta: loyaltyTransactionDelta(tx),
		reason: asString(tx.reason),
		...(tx.orderRef ? { orderRef: tx.orderRef } : {}),
		occurredAt: toIsoDate(tx.occurredAt),
	}));

	return {
		items,
		total: transactions.length,
		page,
		limit,
		expiry: upcoming ? { points: upcoming.points, expiresAt: upcoming.expiresAt.toISOString() } : null,
		expiryMonths,
	};
}
