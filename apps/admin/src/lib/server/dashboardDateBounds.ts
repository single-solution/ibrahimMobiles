import { STORE_TIME_ZONE } from "@store/shared";

/** Days in an ISO week — used when stepping back one full week. */
export const DAYS_PER_WEEK = 7;
/** Denominator for percent calculations (always 100). */
export const PERCENT_DENOMINATOR = 100;

/**
 * Dashboard calendar math runs in the store's time zone (`STORE_TIME_ZONE`),
 * not the server's (usually UTC) — otherwise "today" is offset by the zone and
 * late-evening orders land on the wrong day.
 *
 * Technique: shift an instant into "wall-clock as UTC" (instant + zone
 * offset), do plain UTC calendar arithmetic, then shift back.
 */
const ZONE_PARTS_FORMATTER = new Intl.DateTimeFormat("en-US", {
	timeZone: STORE_TIME_ZONE,
	hourCycle: "h23",
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
});

/** Offset (ms) of the store zone from UTC at `instant`. */
function zoneOffsetMs(instant: Date): number {
	const parts = Object.fromEntries(ZONE_PARTS_FORMATTER.formatToParts(instant).map((part) => [part.type, part.value]));
	const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
	return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Store wall-clock time of `instant`, expressed as a UTC Date (read with getUTC*). */
function toZonedWallClock(instant: Date): Date {
	return new Date(instant.getTime() + zoneOffsetMs(instant));
}

/** Instant for a store wall-clock time given as a UTC Date. */
function fromZonedWallClock(wallClock: Date): Date {
	const guess = new Date(wallClock.getTime() - zoneOffsetMs(wallClock));
	// Re-resolve with the offset at the guessed instant (handles zones with DST).
	return new Date(wallClock.getTime() - zoneOffsetMs(guess));
}

function mapWallClock(date: Date, mutate: (wall: Date) => void): Date {
	const wall = toZonedWallClock(date);
	mutate(wall);
	return fromZonedWallClock(wall);
}

export function startOfDay(date: Date): Date {
	return mapWallClock(date, (wall) => wall.setUTCHours(0, 0, 0, 0));
}

/** Number of days to subtract from `getUTCDay()` (Sun=0…Sat=6) to land on Monday. */
const MONDAY_OFFSET = 6;

export function startOfWeek(date: Date): Date {
	return mapWallClock(date, (wall) => {
		wall.setUTCHours(0, 0, 0, 0);
		const daysSinceMonday = (wall.getUTCDay() + MONDAY_OFFSET) % DAYS_PER_WEEK;
		wall.setUTCDate(wall.getUTCDate() - daysSinceMonday);
	});
}

export function startOfMonth(date: Date): Date {
	return mapWallClock(date, (wall) => {
		wall.setUTCHours(0, 0, 0, 0);
		wall.setUTCDate(1);
	});
}

export function startOfYear(date: Date): Date {
	return mapWallClock(date, (wall) => {
		wall.setUTCHours(0, 0, 0, 0);
		wall.setUTCMonth(0, 1);
	});
}

/** Shift by whole store-calendar days (keeps the wall-clock time). */
export function addStoreDays(date: Date, days: number): Date {
	return mapWallClock(date, (wall) => wall.setUTCDate(wall.getUTCDate() + days));
}

/** Shift by whole store-calendar months (keeps the wall-clock time). */
export function addStoreMonths(date: Date, months: number): Date {
	return mapWallClock(date, (wall) => wall.setUTCMonth(wall.getUTCMonth() + months));
}

/** Shift by whole store-calendar years (keeps the wall-clock time). */
export function addStoreYears(date: Date, years: number): Date {
	return mapWallClock(date, (wall) => wall.setUTCFullYear(wall.getUTCFullYear() + years));
}

const ISO_DATE_LENGTH = 10;

/** `YYYY-MM-DD` of `date` on the store calendar — matches `$dateToString` with `timezone`. */
export function toStoreDateKey(date: Date): string {
	return toZonedWallClock(date).toISOString().slice(0, ISO_DATE_LENGTH);
}
