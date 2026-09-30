/**
 * Wrap a `/api/cron/<job>` handler: bearer auth (`CRON_SECRET`), a `CronRun`
 * record per run (read by the daily health digest, which flags jobs that
 * haven't succeeded in 26h), and an optional heartbeat ping after success —
 * `CRON_HEARTBEAT_URL_<JOB>` (job upper-cased, `-` → `_`, e.g.
 * `CRON_HEARTBEAT_URL_EXPIRE_ORDERS`), a healthchecks.io-style GET URL that
 * alerts when pings stop arriving.
 */
import { after } from "next/server";

import { recordCronRunFinish, recordCronRunStart } from "@store/db";
import { logger } from "@store/shared";

import { isCronRequestAuthorized } from "./cronAuth";
import { resolveCronHeartbeatUrl } from "./cronHeartbeat";

const HEARTBEAT_TIMEOUT_MS = 5_000;

async function pingHeartbeat(job: string): Promise<void> {
	const url = resolveCronHeartbeatUrl(job);
	if (!url) {
		return;
	}
	try {
		const response = await fetch(url, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS) });
		if (!response.ok) {
			logger.warn({ job, status: response.status }, "cron: heartbeat ping rejected");
		}
	} catch (error) {
		logger.warn({ job, error: error instanceof Error ? error.message : String(error) }, "cron: heartbeat ping failed");
	}
}

/** Success = 2xx with `{ ok: true }` (the contract `scripts/run-cron.mjs` checks). */
async function responseSucceeded(response: Response): Promise<{ ok: boolean; error?: string }> {
	if (!response.ok) {
		return { ok: false, error: `HTTP ${response.status}` };
	}
	try {
		const body = (await response.clone().json()) as { ok?: unknown; error?: unknown };
		return body?.ok === true ? { ok: true } : { ok: false, error: typeof body?.error === "string" ? body.error : "ok !== true" };
	} catch {
		return { ok: true };
	}
}

export function withCronRun(job: string, handler: (request: Request) => Promise<Response>): (request: Request) => Promise<Response> {
	return async function cronHandler(request: Request): Promise<Response> {
		if (!isCronRequestAuthorized(request)) {
			return new Response("Unauthorized", { status: 401 });
		}
		const startedAtMs = Date.now();
		const runId = await recordCronRunStart(job, new Date(startedAtMs));
		let response: Response;
		try {
			response = await handler(request);
		} catch (error) {
			logger.error({ job, error }, "cron: job threw");
			await recordCronRunFinish(runId, { ok: false, error: error instanceof Error ? error.message : String(error), startedAtMs });
			return Response.json({ ok: false, error: "Job failed" }, { status: 500 });
		}
		const outcome = await responseSucceeded(response);
		await recordCronRunFinish(runId, { ...outcome, startedAtMs });
		if (outcome.ok) {
			after(() => pingHeartbeat(job));
		}
		return response;
	};
}
