#!/usr/bin/env node
/**
 * Trigger one storefront scheduled job over HTTP — for system cron, a
 * container scheduler, a platform job runner, or CI.
 *
 *   STOREFRONT_URL=https://shop.example.com CRON_SECRET=... node scripts/run-cron.mjs expire-orders
 *
 * Jobs (see docs/go-live.md → Scheduled jobs):
 *   expire-orders   cancel unpaid bank-transfer orders past their hold (hourly)
 *   seo-reconcile   refresh SEO surface stats + catalog cache (daily)
 *   loyalty-expiry  debit loyalty points past the store expiry setting (daily)
 *   health-digest   email staff the daily ops health digest (daily)
 *   notifications   retry failed customer WhatsApp / staff email sends (every 15 min)
 *
 * Env:
 *   STOREFRONT_URL  storefront origin (falls back to STOREFRONT_BASE_URL / NEXT_PUBLIC_STOREFRONT_URL)
 *   CRON_SECRET     same value as the storefront's CRON_SECRET
 *   CRON_TIMEOUT_MS request timeout (default 300000 — seo-reconcile may run for minutes)
 *
 * Exits 0 on a 2xx `{ ok: true }` response, non-zero otherwise (2 = usage /
 * config error, 1 = job failed or unreachable), so schedulers can alert.
 *
 * Only Node built-ins (Node 22 global fetch) — runs without `npm install`.
 */

const JOBS = new Set(["expire-orders", "seo-reconcile", "loyalty-expiry", "notifications", "health-digest"]);
const DEFAULT_TIMEOUT_MS = 300_000;

function fail(code, message) {
	console.error(`[run-cron] ${message}`);
	process.exit(code);
}

const job = process.argv[2];
if (!job || !JOBS.has(job)) {
	fail(2, `usage: node scripts/run-cron.mjs <${[...JOBS].join("|")}>`);
}

const baseUrl = (process.env.STOREFRONT_URL || process.env.STOREFRONT_BASE_URL || process.env.NEXT_PUBLIC_STOREFRONT_URL || "").trim().replace(/\/+$/, "");
const secret = (process.env.CRON_SECRET || "").trim();
if (!baseUrl) {
	fail(2, "STOREFRONT_URL is not set");
}
if (!secret) {
	fail(2, "CRON_SECRET is not set");
}

const timeoutMs = Number(process.env.CRON_TIMEOUT_MS) > 0 ? Number(process.env.CRON_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;
const url = `${baseUrl}/api/cron/${job}`;
const startedAt = Date.now();

try {
	const response = await fetch(url, {
		method: "GET",
		headers: { Authorization: `Bearer ${secret}`, "User-Agent": "store-run-cron/1" },
		signal: AbortSignal.timeout(timeoutMs),
	});
	const text = await response.text();
	let body;
	try {
		body = JSON.parse(text);
	} catch {
		body = undefined;
	}
	const elapsed = `${Date.now() - startedAt}ms`;
	if (!response.ok || body?.ok !== true) {
		fail(1, `${job} failed: HTTP ${response.status} in ${elapsed} — ${text.slice(0, 500)}`);
	}
	console.log(`[run-cron] ${job} ok in ${elapsed}: ${JSON.stringify(body)}`);
} catch (error) {
	fail(1, `${job} request to ${url} failed: ${error instanceof Error ? error.message : String(error)}`);
}
