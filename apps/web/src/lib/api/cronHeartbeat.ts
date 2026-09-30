import { parseAbsoluteBaseUrl } from "@store/shared";

/** `CRON_HEARTBEAT_URL_<JOB>` — job upper-cased, non-alphanumerics → `_`. */
export function cronHeartbeatEnvName(job: string): string {
	return `CRON_HEARTBEAT_URL_${job.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;
}

/** The job's heartbeat URL from env, or `null` when unset / not an absolute http(s) URL. */
export function resolveCronHeartbeatUrl(job: string, env: NodeJS.ProcessEnv = process.env): string | null {
	const raw = env[cronHeartbeatEnvName(job)]?.trim();
	if (!raw) {
		return null;
	}
	try {
		const url = new URL(raw);
		return (url.protocol === "https:" || url.protocol === "http:") && parseAbsoluteBaseUrl(url.origin) ? url.toString() : null;
	} catch {
		return null;
	}
}
