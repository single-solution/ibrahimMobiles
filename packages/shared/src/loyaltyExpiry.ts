/**
 * Loyalty points expiry — pure FIFO lot maths shared by the expiry cron
 * (`@store/db` `expireLoyaltyPoints`), the customer points history API and
 * the account page notice.
 *
 * Model
 * -----
 * Every transaction has an effective signed delta (`loyaltyTransactionDelta`).
 * Credits (positive deltas) open a dated "lot"; debits (negative deltas —
 * redemptions, negative adjustments and earlier `expire` entries) consume the
 * OLDEST remaining lots first (FIFO). A lot expires once
 * `creditDate + expiryMonths ≤ now`; the points still left in expired lots are
 * what the cron debits.
 *
 * Idempotency: the lots that expire are always the oldest ones (month addition
 * is monotone), and the cron's `expire` debit is itself replayed FIFO, so it
 * consumes exactly those lots. A second run over the same data therefore sees
 * no expired points left (and the result is additionally capped at the live
 * balance, which the first run already reduced).
 *
 * Month addition is plain UTC calendar-month addition on the credit instant,
 * clamped to the target month's last day (31 Jan + 1 month → 28/29 Feb). It is
 * deterministic and time-zone free; the store zone (`STORE_TIME_ZONE`) is only
 * used to group same-day expiries for the customer notice.
 *
 * Refunded redemptions come back as positive `adjust` entries and therefore
 * start a fresh lot dated at the refund — customers never lose points because
 * an order was cancelled.
 */

import { storeDateTimeFormat } from "./storeLocale";

/** Minimal transaction shape the maths needs (matches `LoyaltyAccount.transactions[]`). */
export interface LoyaltyLedgerEntry {
	kind: string;
	amount: number;
	occurredAt: Date | string | number;
}

export interface LoyaltyExpiryResult {
	/** Points to debit now (0 when nothing has expired). Never exceeds the balance. */
	expiredPoints: number;
	/**
	 * Conservative scan bound: no credit dated after this instant can have
	 * expired at `now`. Use it to pre-filter accounts in the database.
	 */
	cutoff: Date;
	/** Credit date of the newest lot that expired (for the ledger reason), or null. */
	newestExpiredCreditAt: Date | null;
}

export interface UpcomingLoyaltyExpiry {
	points: number;
	expiresAt: Date;
}

/** Most months a clamped addition can shorten a period by (31 → 28 days). */
const MAX_MONTH_CLAMP_DAYS = 3;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const CREDIT_KINDS = new Set(["earn", "bonus"]);
const DEBIT_KINDS = new Set(["redeem", "expire"]);

/**
 * Effective signed delta of one ledger entry. Stored sign conventions are
 * mixed (checkout writes `redeem` with a positive amount; order transitions
 * write signed `adjust`), so: earn/bonus → +|amount|, redeem/expire →
 * −|amount|, adjust (and anything else) → amount as stored.
 */
export function loyaltyTransactionDelta(tx: Pick<LoyaltyLedgerEntry, "kind" | "amount">): number {
	const amount = Number.isFinite(tx.amount) ? tx.amount : 0;
	if (CREDIT_KINDS.has(tx.kind)) {
		return Math.abs(amount);
	}
	if (DEBIT_KINDS.has(tx.kind)) {
		return -Math.abs(amount);
	}
	return amount;
}

/** UTC calendar-month addition clamped to the target month's last day. */
export function addLoyaltyMonths(date: Date, months: number): Date {
	const year = date.getUTCFullYear();
	const month = date.getUTCMonth() + months;
	const targetYear = year + Math.floor(month / 12);
	const targetMonth = ((month % 12) + 12) % 12;
	const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
	const day = Math.min(date.getUTCDate(), lastDay);
	return new Date(Date.UTC(targetYear, targetMonth, day, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()));
}

interface Lot {
	creditedAt: Date;
	expiresAt: Date;
	remaining: number;
}

function toTime(value: LoyaltyLedgerEntry["occurredAt"]): number {
	const time = new Date(value).getTime();
	return Number.isFinite(time) ? time : 0;
}

/** Replay the ledger FIFO and return the lots that still hold points. */
function remainingLots(transactions: readonly LoyaltyLedgerEntry[], expiryMonths: number): Lot[] {
	const ordered = transactions.map((tx, index) => ({ tx, index, time: toTime(tx.occurredAt) })).sort((a, b) => a.time - b.time || a.index - b.index);

	const lots: Lot[] = [];
	let head = 0;
	/** Debits with no lot left to consume (legacy data) — repaid by later credits. */
	let debt = 0;
	for (const { tx, time } of ordered) {
		const delta = loyaltyTransactionDelta(tx);
		if (delta > 0) {
			const repaid = Math.min(debt, delta);
			debt -= repaid;
			const remaining = delta - repaid;
			if (remaining > 0) {
				const creditedAt = new Date(time);
				lots.push({ creditedAt, expiresAt: addLoyaltyMonths(creditedAt, expiryMonths), remaining });
			}
			continue;
		}
		let toConsume = -delta;
		while (toConsume > 0 && head < lots.length) {
			const lot = lots[head];
			const taken = Math.min(lot.remaining, toConsume);
			lot.remaining -= taken;
			toConsume -= taken;
			if (lot.remaining <= 0) {
				head += 1;
			}
		}
		debt += toConsume;
	}
	return lots.slice(head).filter((lot) => lot.remaining > 0);
}

/**
 * Conservative database pre-filter: no credit dated after this instant can
 * have expired at `now` (month clamping can shorten a period by ≤ 3 days).
 */
export function loyaltyExpiryScanCutoff(now: Date, expiryMonths: number): Date {
	return new Date(addLoyaltyMonths(now, -expiryMonths).getTime() + MAX_MONTH_CLAMP_DAYS * MS_PER_DAY);
}

/**
 * Points that have expired at `now` and are still unspent, capped at the
 * current `balance`. `expiryMonths ≤ 0` means points never expire.
 */
export function computeLoyaltyExpiry(transactions: readonly LoyaltyLedgerEntry[], expiryMonths: number, now: Date, balance: number): LoyaltyExpiryResult {
	const months = Math.floor(expiryMonths);
	if (!(months > 0)) {
		return { expiredPoints: 0, cutoff: now, newestExpiredCreditAt: null };
	}
	const cutoff = loyaltyExpiryScanCutoff(now, months);
	let expired = 0;
	let newestExpiredCreditAt: Date | null = null;
	for (const lot of remainingLots(transactions, months)) {
		if (lot.expiresAt.getTime() > now.getTime()) {
			break;
		}
		expired += lot.remaining;
		newestExpiredCreditAt = lot.creditedAt;
	}
	const cap = Math.max(0, Math.floor(Number.isFinite(balance) ? balance : 0));
	const expiredPoints = Math.max(0, Math.min(Math.floor(expired), cap));
	return { expiredPoints, cutoff, newestExpiredCreditAt: expiredPoints > 0 ? newestExpiredCreditAt : null };
}

const storeDayKeyFormat = storeDateTimeFormat({ year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * The next points to expire after `now`: every remaining lot expiring on the
 * same store-local calendar day as the earliest upcoming one, summed. Points
 * already expired but not yet debited are excluded, and the result is capped
 * at what the balance can still cover. Returns null when nothing is due.
 */
export function upcomingLoyaltyExpiry(transactions: readonly LoyaltyLedgerEntry[], expiryMonths: number, now: Date, balance: number): UpcomingLoyaltyExpiry | null {
	const months = Math.floor(expiryMonths);
	if (!(months > 0)) {
		return null;
	}
	const lots = remainingLots(transactions, months);
	const { expiredPoints } = computeLoyaltyExpiry(transactions, months, now, balance);
	const available = Math.max(0, Math.floor(balance) - expiredPoints);
	const upcoming = lots.filter((lot) => lot.expiresAt.getTime() > now.getTime());
	if (available <= 0 || upcoming.length === 0) {
		return null;
	}
	const first = upcoming[0];
	const dayKey = storeDayKeyFormat.format(first.expiresAt);
	let points = 0;
	for (const lot of upcoming) {
		if (storeDayKeyFormat.format(lot.expiresAt) !== dayKey) {
			break;
		}
		points += lot.remaining;
	}
	const capped = Math.min(Math.floor(points), available);
	return capped > 0 ? { points: capped, expiresAt: first.expiresAt } : null;
}
