/**
 * Progressive per-account lockout for admin sign-in (in addition to the
 * per-IP+email rate limit). Counts consecutive failures per email —
 * existing or not, so the behaviour never reveals whether an account exists —
 * and locks the email for an escalating period once the free attempts are
 * used up. A success clears the counter; failures older than
 * `LOGIN_FAILURE_RESET_MS` are forgotten.
 *
 *   failures 1–4  → no lock
 *   failure  5    → 1 min, 6 → 2 min, 7 → 4 min … doubling, capped at 1 h
 */

export const LOGIN_LOCKOUT_FREE_ATTEMPTS = 4;
export const LOGIN_LOCKOUT_BASE_MS = 60_000;
export const LOGIN_LOCKOUT_MAX_MS = 60 * 60_000;
/** A quiet day resets the counter. */
export const LOGIN_FAILURE_RESET_MS = 24 * 60 * 60_000;

/** Lock duration after the `failures`-th consecutive failure (0 = not locked). */
export function loginLockoutDurationMs(failures: number): number {
	if (!Number.isFinite(failures) || failures <= LOGIN_LOCKOUT_FREE_ATTEMPTS) {
		return 0;
	}
	const exponent = Math.min(failures - LOGIN_LOCKOUT_FREE_ATTEMPTS - 1, 16);
	return Math.min(LOGIN_LOCKOUT_BASE_MS * 2 ** exponent, LOGIN_LOCKOUT_MAX_MS);
}

export interface LoginLockoutState {
	failures: number;
	lockedUntil?: Date | null;
	lastFailureAt?: Date | null;
}

/** Remaining lock time in ms at `nowMs` (0 = may attempt). */
export function loginLockoutRemainingMs(state: LoginLockoutState | null | undefined, nowMs: number = Date.now()): number {
	if (!state?.lockedUntil) {
		return 0;
	}
	return Math.max(0, state.lockedUntil.getTime() - nowMs);
}

/** Failure count to use for the next failure — resets after a quiet period. */
export function effectiveFailureCount(state: LoginLockoutState | null | undefined, nowMs: number = Date.now()): number {
	if (!state || !state.lastFailureAt || nowMs - state.lastFailureAt.getTime() > LOGIN_FAILURE_RESET_MS) {
		return 0;
	}
	return Math.max(0, state.failures);
}
