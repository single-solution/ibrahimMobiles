import { STORE_TIME_ZONE } from "../storeLocale";
import type { OfferSchedule } from "./offerTypes";

const MINUTES_IN_HOUR = 60;
const DAYS_IN_WEEK = 7;

/**
 * Offer day/time windows are authored in store-local time. Evaluating them
 * through `Intl` with the fixed store zone gives the same answer in a
 * store-local browser and a UTC server function, so the discount the shopper
 * sees is the one the server bills.
 */
const OFFER_SCHEDULE_TIME_ZONE = STORE_TIME_ZONE;

const WEEKDAY_INDEX: Readonly<Record<string, number>> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const storeClockFormatter = new Intl.DateTimeFormat("en-US", {
	timeZone: OFFER_SCHEDULE_TIME_ZONE,
	weekday: "short",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

export type OfferUsageFields = {
	usageLimit?: number;
	usageCount?: number;
};

interface StoreClock {
	/** 0 = Sunday … 6 = Saturday, in store time. */
	dayOfWeek: number;
	/** Minutes since store-local midnight. */
	minutes: number;
}

function readStoreClock(now: Date): StoreClock {
	let dayOfWeek = 0;
	let hours = 0;
	let minutes = 0;
	for (const part of storeClockFormatter.formatToParts(now)) {
		if (part.type === "weekday") {
			dayOfWeek = WEEKDAY_INDEX[part.value] ?? 0;
		} else if (part.type === "hour") {
			// Some engines render midnight as "24" even with h23.
			hours = Number(part.value) % 24;
		} else if (part.type === "minute") {
			minutes = Number(part.value);
		}
	}
	return { dayOfWeek, minutes: hours * MINUTES_IN_HOUR + minutes };
}

function parseClockMinutes(value: string | undefined): number | null {
	if (!value) {
		return null;
	}
	const [hoursText, minutesText] = value.split(":");
	const hours = Number(hoursText);
	const minutes = Number(minutesText ?? 0);
	if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
		return null;
	}
	return hours * MINUTES_IN_HOUR + minutes;
}

export function isOfferUsageExhausted(offer: OfferUsageFields): boolean {
	return typeof offer.usageLimit === "number" && offer.usageLimit > 0 && (offer.usageCount ?? 0) >= offer.usageLimit;
}

/**
 * True when `now` falls inside the offer's date range, weekday list and daily
 * time window — all evaluated in the store zone. A window whose start is after
 * its end (e.g. 22:00–02:00) wraps past midnight; the after-midnight part
 * counts toward the weekday the window *started* on.
 */
export function isOfferActiveSchedule(schedule: OfferSchedule, now = new Date()): boolean {
	if (schedule.startDate && now < new Date(schedule.startDate)) {
		return false;
	}
	if (schedule.endDate && now > new Date(schedule.endDate)) {
		return false;
	}

	const clock = readStoreClock(now);
	const startMinutes = parseClockMinutes(schedule.startTime);
	const endMinutes = parseClockMinutes(schedule.endTime);
	let windowDay = clock.dayOfWeek;

	if (startMinutes !== null || endMinutes !== null) {
		const current = clock.minutes;
		if (startMinutes !== null && endMinutes !== null && startMinutes > endMinutes) {
			const inEveningPart = current >= startMinutes;
			const inMorningPart = current <= endMinutes;
			if (!inEveningPart && !inMorningPart) {
				return false;
			}
			if (inMorningPart && !inEveningPart) {
				windowDay = (clock.dayOfWeek + DAYS_IN_WEEK - 1) % DAYS_IN_WEEK;
			}
		} else {
			if (startMinutes !== null && current < startMinutes) {
				return false;
			}
			if (endMinutes !== null && current > endMinutes) {
				return false;
			}
		}
	}

	if (schedule.daysOfWeek && schedule.daysOfWeek.length > 0 && !schedule.daysOfWeek.includes(windowDay)) {
		return false;
	}

	return true;
}

export function isOfferEligible(offer: OfferUsageFields & { schedule: OfferSchedule }, now = new Date()): boolean {
	return isOfferActiveSchedule(offer.schedule, now) && !isOfferUsageExhausted(offer);
}
