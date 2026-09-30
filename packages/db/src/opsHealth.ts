import mongoose, { type Model } from "mongoose";

import { logger, STORE_SETTING_DEFAULTS, STORE_TIME_ZONE } from "@store/shared";

import { connectDB } from "./connection";
import { CronRun } from "./models/CronRun";
import { OpsCounter } from "./models/OpsCounter";
import { Order } from "./models/Order";
import { Product } from "./models/Product";
import { getStoreSettings } from "./storeSettings";

/**
 * Operational health: per-day counters (OTP sends / failures), cron run
 * records, and the data + text of the daily staff health digest
 * (`/api/cron/health-digest`). Counter / run writes never throw — telemetry
 * must not break the request it measures.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const OPS_COUNTER_RETENTION_MS = 40 * DAY_MS;
const CRON_RUN_RETENTION_MS = 30 * DAY_MS;
/** A job whose last successful run is older than this is flagged. */
export const CRON_STALE_AFTER_MS = 26 * HOUR_MS;
/** Orders sitting in one status longer than this are "stuck". */
export const ORDER_STUCK_AFTER_MS = 24 * HOUR_MS;
/** Flag OTP delivery when at least this share of sends failed (and enough volume). */
export const OTP_FAILURE_RATE_ALERT = 0.2;
const OTP_FAILURE_MIN_VOLUME = 5;
const DIGEST_LIST_LIMIT = 10;

/** Jobs expected to report (others are picked up from `CronRun` rows as they appear). */
export const KNOWN_CRON_JOBS = ["expire-orders", "seo-reconcile", "loyalty-expiry", "notifications", "health-digest"] as const;

export const OPS_COUNTERS = {
	otpSent: "otp.sent",
	otpFailed: "otp.failed",
} as const;

/** `YYYY-MM-DD` of `date` in the store time zone. */
export function storeDayKey(date: Date = new Date(), timeZone: string = STORE_TIME_ZONE): string {
	return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export async function incrementOpsCounter(name: string, by = 1, now: Date = new Date()): Promise<void> {
	try {
		await connectDB();
		const day = storeDayKey(now);
		await OpsCounter.updateOne(
			{ _id: `${name}:${day}` },
			{ $inc: { count: by }, $setOnInsert: { name, day, expiresAt: new Date(now.getTime() + OPS_COUNTER_RETENTION_MS) } },
			{ upsert: true },
		);
	} catch (error) {
		logger.warn({ name, error: error instanceof Error ? error.message : String(error) }, "ops-counter: increment failed");
	}
}

/** Sum of each counter over the given store days. */
export async function readOpsCounters(names: readonly string[], days: readonly string[]): Promise<Record<string, number>> {
	const ids = names.flatMap((name) => days.map((day) => `${name}:${day}`));
	const rows = await OpsCounter.find({ _id: { $in: ids } })
		.select({ name: 1, count: 1 })
		.lean<Array<{ name: string; count: number }>>();
	const totals: Record<string, number> = Object.fromEntries(names.map((name) => [name, 0]));
	for (const row of rows) {
		totals[row.name] = (totals[row.name] ?? 0) + (row.count ?? 0);
	}
	return totals;
}

/* ------------------------------------------------------------------------ */
/* Cron runs                                                                 */
/* ------------------------------------------------------------------------ */

export async function recordCronRunStart(job: string, now: Date = new Date()): Promise<string | null> {
	try {
		await connectDB();
		const row = await CronRun.create({ job, startedAt: now, ok: false, expiresAt: new Date(now.getTime() + CRON_RUN_RETENTION_MS) });
		return String(row._id);
	} catch (error) {
		logger.warn({ job, error: error instanceof Error ? error.message : String(error) }, "cron-run: start record failed");
		return null;
	}
}

export async function recordCronRunFinish(runId: string | null, result: { ok: boolean; error?: string; startedAtMs: number }): Promise<void> {
	if (!runId) {
		return;
	}
	try {
		const finishedAt = new Date();
		await CronRun.updateOne(
			{ _id: runId },
			{ $set: { ok: result.ok, finishedAt, durationMs: Math.max(0, finishedAt.getTime() - result.startedAtMs), ...(result.error ? { error: result.error.slice(0, 300) } : {}) } },
		);
	} catch (error) {
		logger.warn({ runId, error: error instanceof Error ? error.message : String(error) }, "cron-run: finish record failed");
	}
}

/* ------------------------------------------------------------------------ */
/* Digest                                                                    */
/* ------------------------------------------------------------------------ */

export interface CronJobHealth {
	job: string;
	lastSuccessAt: Date | null;
	lastRunAt: Date | null;
	lastRunOk: boolean | null;
	lastError?: string;
}

export interface HealthDigestData {
	generatedAt: Date;
	stuckConfirmed: { count: number; examples: string[] };
	awaitingPayment: { count: number; overdue: number };
	awaitingConfirmation: { count: number; overdue: number };
	lowStock: { threshold: number; count: number; examples: string[] };
	notifications: { available: boolean; failed: number; pendingOverdue: number };
	otp: { sent: number; failed: number };
	cronJobs: CronJobHealth[];
}

export interface HealthDigest {
	subject: string;
	text: string;
	alerts: string[];
}

function formatAge(from: Date | null, now: Date): string {
	if (!from) {
		return "never";
	}
	const hours = Math.floor((now.getTime() - from.getTime()) / HOUR_MS);
	return hours < 1 ? "<1h ago" : hours < 48 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

/** Pure: turn digest data into alerts + a plain-text email. */
export function buildHealthDigest(data: HealthDigestData, siteName = "Store"): HealthDigest {
	const now = data.generatedAt;
	const alerts: string[] = [];
	if (data.stuckConfirmed.count > 0) {
		alerts.push(`${data.stuckConfirmed.count} order(s) confirmed more than 24h ago and not yet packed`);
	}
	if (data.awaitingPayment.overdue > 0) {
		alerts.push(`${data.awaitingPayment.overdue} order(s) awaiting payment for more than 24h`);
	}
	if (data.awaitingConfirmation.overdue > 0) {
		alerts.push(`${data.awaitingConfirmation.overdue} COD order(s) awaiting confirmation for more than 24h`);
	}
	if (data.lowStock.count > 0) {
		alerts.push(`${data.lowStock.count} variant(s) at or below the low-stock threshold (${data.lowStock.threshold})`);
	}
	if (data.notifications.failed > 0 || data.notifications.pendingOverdue > 0) {
		alerts.push(`${data.notifications.failed} notification(s) failed permanently, ${data.notifications.pendingOverdue} still retrying for over 1h`);
	}
	const otpTotal = data.otp.sent + data.otp.failed;
	const otpFailureRate = otpTotal > 0 ? data.otp.failed / otpTotal : 0;
	if (data.otp.failed > 0 && otpTotal >= OTP_FAILURE_MIN_VOLUME && otpFailureRate >= OTP_FAILURE_RATE_ALERT) {
		alerts.push(`OTP delivery failing: ${data.otp.failed} of ${otpTotal} sends (${Math.round(otpFailureRate * 100)}%) today + yesterday`);
	}
	const staleJobs = data.cronJobs.filter((job) => !job.lastSuccessAt || now.getTime() - job.lastSuccessAt.getTime() > CRON_STALE_AFTER_MS);
	for (const job of staleJobs) {
		alerts.push(`Scheduled job "${job.job}" has not succeeded in 26h (last success: ${formatAge(job.lastSuccessAt, now)})`);
	}

	const lines: string[] = [];
	lines.push(alerts.length > 0 ? `${alerts.length} item(s) need attention:` : "All clear — nothing needs attention.");
	for (const alert of alerts) {
		lines.push(`  • ${alert}`);
	}
	lines.push("", "Orders");
	lines.push(`  Confirmed > 24h (not packed): ${data.stuckConfirmed.count}${data.stuckConfirmed.examples.length ? ` — ${data.stuckConfirmed.examples.join(", ")}` : ""}`);
	lines.push(`  Awaiting payment: ${data.awaitingPayment.count} (${data.awaitingPayment.overdue} over 24h)`);
	lines.push(`  Awaiting COD confirmation: ${data.awaitingConfirmation.count} (${data.awaitingConfirmation.overdue} over 24h)`);
	lines.push("", "Stock");
	lines.push(`  Low stock (≤ ${data.lowStock.threshold}, in stock): ${data.lowStock.count}${data.lowStock.examples.length ? ` — ${data.lowStock.examples.join(", ")}` : ""}`);
	lines.push("", "Notifications");
	lines.push(data.notifications.available ? `  Failed: ${data.notifications.failed} · retrying > 1h: ${data.notifications.pendingOverdue}` : "  Outbox not configured");
	lines.push(`  OTP (today + yesterday): ${data.otp.sent} sent, ${data.otp.failed} failed${otpTotal > 0 ? ` (${Math.round(otpFailureRate * 100)}% failure)` : ""}`);
	lines.push("", "Scheduled jobs (last success)");
	for (const job of data.cronJobs) {
		const flag = staleJobs.includes(job) ? "  ⚠" : "  ✓";
		lines.push(`${flag} ${job.job}: ${formatAge(job.lastSuccessAt, now)}${job.lastRunOk === false && job.lastError ? ` — last run failed: ${job.lastError}` : ""}`);
	}

	const subject = alerts.length > 0 ? `${siteName} health: ${alerts.length} item(s) need attention` : `${siteName} health: all clear`;
	return { subject, text: lines.join("\n"), alerts };
}

interface LowStockRow {
	name: string;
	gradeSlug: string;
	quantity: number;
}

/** Gather digest data (read-only). */
export async function collectHealthDigestData(now: Date = new Date()): Promise<HealthDigestData> {
	await connectDB();
	const stuckBefore = new Date(now.getTime() - ORDER_STUCK_AFTER_MS);
	const settings = await getStoreSettings();
	const rawThreshold = Number(settings.lowStockThreshold);
	const threshold = Number.isFinite(rawThreshold) && rawThreshold >= 0 ? Math.floor(rawThreshold) : STORE_SETTING_DEFAULTS.lowStockThreshold;

	// "Confirmed since" = last timeline entry into `confirmed` (fallback updatedAt).
	const stuckConfirmedPipeline = [
		{ $match: { status: "confirmed" } },
		{
			$addFields: {
				_confirmedAt: {
					$ifNull: [{ $max: { $map: { input: { $filter: { input: "$timeline", cond: { $eq: ["$$this.status", "confirmed"] } } }, in: "$$this.occurredAt" } } }, "$updatedAt"],
				},
			},
		},
		{ $match: { _confirmedAt: { $lt: stuckBefore } } },
		{ $sort: { _confirmedAt: 1 as const } },
		{ $facet: { count: [{ $count: "n" }], examples: [{ $limit: DIGEST_LIST_LIMIT }, { $project: { orderNumber: 1 } }] } },
	];

	const lowStockPipeline = [
		{ $match: { isActive: true, isArchived: false } },
		{ $unwind: "$variants" },
		{ $match: { "variants.forceOutOfStock": { $ne: true }, "variants.quantity": { $gt: 0, $lte: threshold } } },
		{ $sort: { "variants.quantity": 1 as const, name: 1 as const } },
		{
			$facet: {
				count: [{ $count: "n" }],
				examples: [{ $limit: DIGEST_LIST_LIMIT }, { $project: { _id: 0, name: 1, gradeSlug: "$variants.gradeSlug", quantity: "$variants.quantity" } }],
			},
		},
	];

	const Outbox = mongoose.models.NotificationOutbox as Model<unknown> | undefined;
	const knownJobs = new Set<string>(KNOWN_CRON_JOBS);
	for (const job of (await CronRun.distinct("job")) as string[]) {
		knownJobs.add(job);
	}
	// The digest can't vouch for itself (its own run is in progress) — its
	// `CRON_HEARTBEAT_URL_HEALTH_DIGEST` ping covers it.
	knownJobs.delete("health-digest");
	const days = [storeDayKey(now), storeDayKey(new Date(now.getTime() - DAY_MS))];

	const [
		stuckConfirmed,
		awaitingPaymentCount,
		awaitingPaymentOverdue,
		awaitingConfirmationCount,
		awaitingConfirmationOverdue,
		lowStock,
		outboxFailed,
		outboxPending,
		otp,
		cronJobs,
	] = await Promise.all([
		Order.aggregate<{ count: Array<{ n: number }>; examples: Array<{ orderNumber: string }> }>(stuckConfirmedPipeline as never[]),
		Order.countDocuments({ status: "pending-payment" }),
		Order.countDocuments({ status: "pending-payment", placedAt: { $lt: stuckBefore } }),
		Order.countDocuments({ status: "awaiting-confirmation" }),
		Order.countDocuments({ status: "awaiting-confirmation", placedAt: { $lt: stuckBefore } }),
		Product.aggregate<{ count: Array<{ n: number }>; examples: LowStockRow[] }>(lowStockPipeline as never[]),
		Outbox ? Outbox.countDocuments({ status: "failed", updatedAt: { $gte: new Date(now.getTime() - DAY_MS) } } as never) : Promise.resolve(0),
		Outbox ? Outbox.countDocuments({ status: "pending", createdAt: { $lt: new Date(now.getTime() - HOUR_MS) } } as never) : Promise.resolve(0),
		readOpsCounters([OPS_COUNTERS.otpSent, OPS_COUNTERS.otpFailed], days),
		Promise.all(
			[...knownJobs].sort().map(async (job): Promise<CronJobHealth> => {
				const [lastSuccess, lastRun] = await Promise.all([
					CronRun.findOne({ job, ok: true }).sort({ startedAt: -1 }).select({ startedAt: 1 }).lean<{ startedAt: Date }>(),
					CronRun.findOne({ job })
						.sort({ startedAt: -1 })
						.select({ startedAt: 1, ok: 1, error: 1, finishedAt: 1 })
						.lean<{ startedAt: Date; ok: boolean; error?: string; finishedAt?: Date }>(),
				]);
				return {
					job,
					lastSuccessAt: lastSuccess?.startedAt ?? null,
					lastRunAt: lastRun?.startedAt ?? null,
					// A run with no finish yet is still in progress — not a failure.
					lastRunOk: lastRun ? (lastRun.finishedAt ? lastRun.ok : null) : null,
					lastError: lastRun?.error,
				};
			}),
		),
	]);

	const stuckRow = stuckConfirmed[0];
	const lowRow = lowStock[0];
	return {
		generatedAt: now,
		stuckConfirmed: { count: stuckRow?.count[0]?.n ?? 0, examples: (stuckRow?.examples ?? []).map((row) => row.orderNumber) },
		awaitingPayment: { count: awaitingPaymentCount, overdue: awaitingPaymentOverdue },
		awaitingConfirmation: { count: awaitingConfirmationCount, overdue: awaitingConfirmationOverdue },
		lowStock: { threshold, count: lowRow?.count[0]?.n ?? 0, examples: (lowRow?.examples ?? []).map((row) => `${row.name} (${row.gradeSlug}) ×${row.quantity}`) },
		notifications: { available: Boolean(Outbox), failed: outboxFailed, pendingOverdue: outboxPending },
		otp: { sent: otp[OPS_COUNTERS.otpSent] ?? 0, failed: otp[OPS_COUNTERS.otpFailed] ?? 0 },
		cronJobs,
	};
}
