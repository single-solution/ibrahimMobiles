/**
 * Browser error reporting — client-safe (no Node / pino imports).
 *
 * Both apps mount a `ClientErrorReporter` that calls
 * `installClientErrorReporter()` once; the React error boundaries call
 * `reportClientError()` directly. Reports go to same-origin
 * `POST /api/client-errors`, whose handler re-runs
 * `sanitizeClientErrorReport()` (never trust the browser) and logs a warn line.
 *
 * Budget per page load: identical messages are deduped and at most
 * `CLIENT_ERROR_MAX_REPORTS_PER_PAGE` reports leave the browser, so an error
 * in a render loop can't flood the endpoint (the route is rate limited too).
 */

export const CLIENT_ERROR_ENDPOINT = "/api/client-errors";
export const CLIENT_ERROR_MAX_MESSAGE_LENGTH = 2 * 1024;
export const CLIENT_ERROR_MAX_STACK_LENGTH = 8 * 1024;
/** Hard cap on the request body the route accepts. */
export const CLIENT_ERROR_MAX_BODY_BYTES = 16 * 1024;
export const CLIENT_ERROR_MAX_REPORTS_PER_PAGE = 5;
const MAX_SHORT_FIELD_LENGTH = 200;
const MAX_PATH_LENGTH = 512;
const MAX_POSITION = 10_000_000;

export const CLIENT_ERROR_KINDS = ["error", "unhandledrejection", "boundary", "global-boundary"] as const;
export type ClientErrorKind = (typeof CLIENT_ERROR_KINDS)[number];

export interface ClientErrorReport {
	kind: ClientErrorKind;
	message: string;
	stack?: string;
	/** Script URL the error came from (query / hash stripped). */
	source?: string;
	line?: number;
	column?: number;
	/** Next.js error digest (server-rendered errors) — correlates with `onRequestError`. */
	digest?: string;
	/** Page path without query string or hash (those may carry PII). */
	path: string;
}

export function truncate(value: string, max: number): string {
	return value.length > max ? value.slice(0, max) : value;
}

/**
 * Pathname only: drops `?query` and `#hash`, and reduces absolute URLs to
 * their path (script URLs keep their origin so CDN vs. same-origin is visible).
 */
export function stripQuery(value: string, options: { keepOrigin?: boolean } = {}): string {
	const trimmed = value.trim();
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
		try {
			const url = new URL(trimmed);
			return options.keepOrigin ? `${url.origin}${url.pathname}` : url.pathname;
		} catch {
			// fall through to plain string stripping
		}
	}
	const cut = trimmed.search(/[?#]/);
	return cut === -1 ? trimmed : trimmed.slice(0, cut);
}

function optionalString(value: unknown, max: number): string | undefined {
	if (typeof value !== "string") {
		return undefined;
	}
	const trimmed = value.trim();
	return trimmed ? truncate(trimmed, max) : undefined;
}

function optionalPosition(value: unknown): number | undefined {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_POSITION ? value : undefined;
}

/**
 * Validate + normalise an untrusted payload. Returns `null` when it isn't a
 * report at all (no message). Unknown fields are dropped.
 */
export function sanitizeClientErrorReport(input: unknown): ClientErrorReport | null {
	if (!input || typeof input !== "object" || Array.isArray(input)) {
		return null;
	}
	const raw = input as Record<string, unknown>;
	const message = optionalString(raw.message, CLIENT_ERROR_MAX_MESSAGE_LENGTH);
	if (!message) {
		return null;
	}
	const kind = CLIENT_ERROR_KINDS.includes(raw.kind as ClientErrorKind) ? (raw.kind as ClientErrorKind) : "error";
	const path = typeof raw.path === "string" ? truncate(stripQuery(raw.path), MAX_PATH_LENGTH) || "/" : "/";
	const source = typeof raw.source === "string" ? optionalString(stripQuery(raw.source, { keepOrigin: true }), MAX_PATH_LENGTH) : undefined;

	const report: ClientErrorReport = { kind, message, path };
	const stack = optionalString(raw.stack, CLIENT_ERROR_MAX_STACK_LENGTH);
	const digest = optionalString(raw.digest, MAX_SHORT_FIELD_LENGTH);
	const line = optionalPosition(raw.line);
	const column = optionalPosition(raw.column);
	if (stack) report.stack = stack;
	if (source) report.source = source;
	if (line !== undefined) report.line = line;
	if (column !== undefined) report.column = column;
	if (digest) report.digest = digest;
	return report;
}

/** Message + stack from whatever was thrown / rejected. */
export function describeThrown(value: unknown): { message: string; stack?: string } {
	if (value instanceof Error) {
		return { message: value.message || value.name || "Error", stack: value.stack };
	}
	if (typeof value === "string") {
		return { message: value };
	}
	try {
		return { message: JSON.stringify(value) ?? String(value) };
	} catch {
		return { message: String(value) };
	}
}

export interface ClientErrorSampler {
	/** True when this report should be sent; records it against the budget. */
	shouldReport(report: Pick<ClientErrorReport, "kind" | "message" | "digest">): boolean;
}

/** Dedupe identical (kind, message, digest) and stop after `maxReports`. */
export function createClientErrorSampler(maxReports = CLIENT_ERROR_MAX_REPORTS_PER_PAGE): ClientErrorSampler {
	const seen = new Set<string>();
	return {
		shouldReport(report) {
			if (seen.size >= maxReports) {
				return false;
			}
			const key = `${report.kind}\u0000${report.message}\u0000${report.digest ?? ""}`;
			if (seen.has(key)) {
				return false;
			}
			seen.add(key);
			return true;
		},
	};
}

/* ── Browser side ─────────────────────────────────────────────────────── */

let pageSampler: ClientErrorSampler | null = null;

function sendReport(report: ClientErrorReport): void {
	const body = JSON.stringify(report);
	if (body.length > CLIENT_ERROR_MAX_BODY_BYTES) {
		return;
	}
	try {
		if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
			const sent = navigator.sendBeacon(CLIENT_ERROR_ENDPOINT, new Blob([body], { type: "application/json" }));
			if (sent) {
				return;
			}
		}
		void fetch(CLIENT_ERROR_ENDPOINT, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body,
			keepalive: true,
			credentials: "same-origin",
		}).catch(() => undefined);
	} catch {
		// Reporting must never throw into the page.
	}
}

/** Report one browser error (sanitised, deduped, capped per page load). No-op on the server. */
export function reportClientError(input: Omit<ClientErrorReport, "path"> & { path?: string }): void {
	if (typeof window === "undefined") {
		return;
	}
	try {
		const report = sanitizeClientErrorReport({ ...input, path: input.path ?? window.location.pathname });
		if (!report) {
			return;
		}
		pageSampler ??= createClientErrorSampler();
		if (pageSampler.shouldReport(report)) {
			sendReport(report);
		}
	} catch {
		// Never throw from the reporter.
	}
}

/** Report a React error-boundary error (`digest` when Next provides one). */
export function reportBoundaryError(error: Error & { digest?: string }, kind: "boundary" | "global-boundary" = "boundary"): void {
	const { message, stack } = describeThrown(error);
	reportClientError({ kind, message, stack, digest: error?.digest });
}

/** Install window `error` + `unhandledrejection` listeners; returns an uninstall function. */
export function installClientErrorReporter(): () => void {
	if (typeof window === "undefined") {
		return () => undefined;
	}
	const onError = (event: ErrorEvent) => {
		// Resource load failures (img/script 404s) arrive without `message`/`error` — skip them.
		if (!event.message && !event.error) {
			return;
		}
		const thrown = event.error ? describeThrown(event.error) : { message: event.message };
		reportClientError({
			kind: "error",
			message: thrown.message || event.message,
			stack: thrown.stack,
			source: event.filename || undefined,
			line: event.lineno || undefined,
			column: event.colno || undefined,
		});
	};
	const onRejection = (event: PromiseRejectionEvent) => {
		const { message, stack } = describeThrown(event.reason);
		reportClientError({ kind: "unhandledrejection", message, stack });
	};
	window.addEventListener("error", onError);
	window.addEventListener("unhandledrejection", onRejection);
	return () => {
		window.removeEventListener("error", onError);
		window.removeEventListener("unhandledrejection", onRejection);
	};
}
