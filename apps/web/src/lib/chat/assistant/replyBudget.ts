/**
 * Daily LLM budgets for the chat assistant (audit #35). Each assistant reply
 * can cost up to four provider calls, so an open chat endpoint is an easy way
 * to burn the provider bill. Three independent caps, all per UTC-ish rolling
 * window of 24h via the shared rate limiter (Redis REST or MongoDB-backed,
 * in-memory per instance only as a fail-open fallback):
 *
 *   - per client IP          — `ASSISTANT_DAILY_PER_IP`       (default 60)
 *   - per customer / thread  — `ASSISTANT_DAILY_PER_CUSTOMER` (default 40)
 *   - global                 — `ASSISTANT_DAILY_CAP`          (default 500)
 *
 * When any cap is hit the reply still happens, but from the deterministic
 * data-driven fallback (no provider call).
 */

import { checkRateLimit, getClientIp, logger } from "@store/shared";

const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULT_PER_IP = 60;
const DEFAULT_PER_CUSTOMER = 40;
const DEFAULT_GLOBAL = 500;

function readPositiveIntEnv(name: string, fallback: number): number {
	const parsed = Number.parseInt(process.env[name] ?? "", 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Consume one unit from each budget. Returns `true` when the LLM may be
 * called. Checks run in order and stop at the first exhausted budget so a
 * blocked IP doesn't also drain the global counter.
 */
export async function consumeAssistantReplyBudget(input: { ip: string; customerKey: string }): Promise<boolean> {
	const checks = [
		{ scope: "assistant-daily-ip", key: input.ip, max: readPositiveIntEnv("ASSISTANT_DAILY_PER_IP", DEFAULT_PER_IP) },
		{ scope: "assistant-daily-customer", key: input.customerKey, max: readPositiveIntEnv("ASSISTANT_DAILY_PER_CUSTOMER", DEFAULT_PER_CUSTOMER) },
		{ scope: "assistant-daily-global", key: "all", max: readPositiveIntEnv("ASSISTANT_DAILY_CAP", DEFAULT_GLOBAL) },
	];
	for (const check of checks) {
		const { isAllowed } = await checkRateLimit({ ...check, windowMs: DAY_MS });
		if (!isAllowed) {
			logger.warn({ scope: check.scope, max: check.max }, "chat-assistant: daily LLM budget exhausted, using fallback reply");
			return false;
		}
	}
	return true;
}

export function assistantBudgetIp(request: Request): string {
	return getClientIp(request);
}
