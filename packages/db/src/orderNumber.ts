/**
 * Order-number generation.
 *
 * Format: `<PREFIX>-YYYY-NNNN` (prefix from `ORDER_NUMBER_PREFIX`, default
 * `IM`) where NNNN is a per-year sequence (zero-padded to at
 * least four digits; it simply grows wider past 9999). The year is the
 * store's calendar year in `STORE_TIME_ZONE`, so an order placed at 02:00 store
 * time on 1 January belongs to the new year even though UTC is still in December.
 *
 * Sequence source: a `Counter` document per year (`orderNumber:YYYY`) bumped
 * with an atomic `$inc`, so concurrent checkouts always receive distinct
 * numbers and ordering is numeric (no string-sort break at 10000). The first
 * call in a year with no counter seeds it from the highest *numeric* suffix
 * already used, so switching over from the old read-max strategy never
 * reissues an existing number.
 *
 * `createWithUniqueOrderNumber` still retries on an `orderNumber` duplicate
 * key as a belt-and-braces guard (e.g. a hand-inserted order).
 */

import { logger, STORE_TIME_ZONE } from "@store/shared";

import { Counter } from "./models/Counter";
import { Order } from "./models/Order";
import { isMongoDuplicateKeyErrorOn } from "./mongoErrors";

/** Retry budget for `createWithUniqueOrderNumber`. */
const MAX_GENERATION_ATTEMPTS = 5;
/** Width of the zero-padded sequence portion of an order number. */
const SEQUENCE_PAD_WIDTH = 4;

/** Default order-number prefix when `ORDER_NUMBER_PREFIX` is unset. */
const DEFAULT_ORDER_NUMBER_PREFIX = "IM";
/** Allowed prefix shape — keeps numbers URL-safe and the lookup regex literal. */
const ORDER_NUMBER_PREFIX_PATTERN = /^[A-Z0-9]{1,8}$/;

/**
 * Order-number prefix (`ORDER_NUMBER_PREFIX`, uppercase letters/digits, max
 * 8). Set it once before launch: changing it later only affects new orders —
 * existing orders keep their numbers and the per-year counter continues.
 */
function orderNumberPrefix(): string {
	const configured = process.env.ORDER_NUMBER_PREFIX?.trim().toUpperCase();
	return configured && ORDER_NUMBER_PREFIX_PATTERN.test(configured) ? configured : DEFAULT_ORDER_NUMBER_PREFIX;
}

const MIN_VALID_YEAR = 2000;
const MAX_VALID_YEAR = 2100;

const storeYearFormatter = new Intl.DateTimeFormat("en-US", { timeZone: STORE_TIME_ZONE, year: "numeric" });

/** Calendar year of `date` in the store's time zone (`STORE_TIME_ZONE`). */
export function storeCalendarYear(date: Date = new Date()): number {
	return Number(storeYearFormatter.format(date));
}

function buildOrderNumber(year: number, sequence: number): string {
	return `${orderNumberPrefix()}-${year}-${sequence.toString().padStart(SEQUENCE_PAD_WIDTH, "0")}`;
}

function counterId(year: number): string {
	return `orderNumber:${year}`;
}

/** Highest numeric sequence already used for `year` (0 when none). */
async function highestExistingSequence(year: number): Promise<number> {
	const prefix = `${orderNumberPrefix()}-${year}-`;
	const [row] = await Order.aggregate<{ maxSequence: number | null }>([
		{ $match: { orderNumber: { $regex: `^${prefix}` } } },
		{
			$project: {
				sequence: {
					$convert: {
						input: { $substrCP: ["$orderNumber", prefix.length, { $strLenCP: "$orderNumber" }] },
						to: "int",
						onError: null,
						onNull: null,
					},
				},
			},
		},
		{ $group: { _id: null, maxSequence: { $max: "$sequence" } } },
	]);
	return typeof row?.maxSequence === "number" && row.maxSequence > 0 ? row.maxSequence : 0;
}

/**
 * Returns the next order number for the store's current calendar year.
 * Every call consumes a sequence value (gaps are fine; duplicates are not).
 */
export async function nextOrderNumberForYear(year = storeCalendarYear()): Promise<string> {
	if (!Number.isInteger(year) || year < MIN_VALID_YEAR || year > MAX_VALID_YEAR) {
		throw new Error(`Invalid year for order number generation: ${String(year)}`);
	}

	const id = counterId(year);
	let counter = await Counter.findOneAndUpdate({ _id: id }, { $inc: { seq: 1 } }, { new: true }).lean();
	if (!counter) {
		// First order of the year (or first run after the counter migration):
		// seed from existing orders. `$max` makes concurrent seeders converge on
		// the same floor; the `$inc` that follows still hands out distinct values.
		const floor = await highestExistingSequence(year);
		try {
			await Counter.updateOne({ _id: id }, { $max: { seq: floor } }, { upsert: true });
		} catch (error) {
			// Two seeders raced on the upsert — the other one created the doc.
			if (!isMongoDuplicateKeyErrorOn(error, "_id")) {
				throw error;
			}
		}
		counter = await Counter.findOneAndUpdate({ _id: id }, { $inc: { seq: 1 } }, { new: true }).lean();
	}
	if (!counter) {
		throw new Error("Failed to allocate an order number.");
	}
	return buildOrderNumber(year, counter.seq);
}

/**
 * Run `attempt(orderNumber)` up to N times, retrying only when MongoDB
 * rejects the insert on the `orderNumber` unique index. Any other error
 * (including an idempotency-key duplicate) is rethrown immediately.
 */
export async function createWithUniqueOrderNumber<T>(attempt: (orderNumber: string) => Promise<T>): Promise<T> {
	let lastError: unknown;
	for (let i = 0; i < MAX_GENERATION_ATTEMPTS; i += 1) {
		const orderNumber = await nextOrderNumberForYear();
		try {
			return await attempt(orderNumber);
		} catch (error) {
			if (!isMongoDuplicateKeyErrorOn(error, "orderNumber")) {
				throw error;
			}
			lastError = error;
			logger.warn({ orderNumber }, "Order number collision — retrying with next sequence value");
		}
	}
	throw lastError ?? new Error("Failed to allocate a unique order number.");
}
