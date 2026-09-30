/**
 * Connectivity.pk WhatsApp gateway client — the one transport shared by
 * customer sign-in OTPs (`apps/web/src/lib/otp`) and customer order
 * notifications (`sendCustomerWhatsApp`). Server-only.
 *
 * API: POST https://connectivity.pk/api/messages/chat, form-encoded
 * `instance_id`, `token`, `to`, `body`, `priority`. Credentials and the
 * message are sent only in the POST body — never in the query string, where
 * they'd land in gateway / proxy access logs.
 *
 * The gateway can answer HTTP 200 for a rejected message (bad token, expired
 * instance, no balance, invalid number) with the failure in the JSON body, so
 * a 2xx alone is not treated as delivered — see `parseConnectivityPkResponse`.
 */

import type { IntegrationSettingsValues } from "../integration/integrationSettingsSchema";
import { logger } from "../logger";
import { maskPhone } from "../mask";
import { toInternationalDigits } from "../phone";

export const DEFAULT_CONNECTIVITY_API_URL = "https://connectivity.pk/api/messages/chat";
const CONNECTIVITY_HOST = "connectivity.pk";
const CONNECTIVITY_TIMEOUT_MS = 12_000;
/** Max chars of a gateway error carried into results / logs. */
const GATEWAY_ERROR_SNIPPET_CHARS = 200;
const HTTP_CLIENT_ERROR_MIN = 400;
const HTTP_SERVER_ERROR_MIN = 500;
const HTTP_TOO_MANY_REQUESTS = 429;

export interface ConnectivityPkConfig {
	token: string;
	instanceId: string;
	apiUrl: string;
}

export type ConnectivityPkSendResult = { ok: true } | { ok: false; error: string; status?: number; retryable: boolean };

type ConnectivitySettings = Pick<IntegrationSettingsValues, "connectivityApiKey" | "connectivitySenderId" | "connectivityApiUrl">;

/**
 * Only allow https URLs on connectivity.pk (or a subdomain). Anything else —
 * a typo, or an admin pointing the gateway at an arbitrary host that would
 * then receive our token and every message — falls back to the default.
 */
export function resolveConnectivityApiUrl(rawUrl: string): string {
	if (!rawUrl || rawUrl.includes("send-whatsapp")) {
		return DEFAULT_CONNECTIVITY_API_URL;
	}
	try {
		const url = new URL(rawUrl);
		const host = url.hostname.toLowerCase();
		const isAllowedHost = host === CONNECTIVITY_HOST || host.endsWith(`.${CONNECTIVITY_HOST}`);
		if (url.protocol !== "https:" || !isAllowedHost || url.username || url.password) {
			logger.warn({ host }, "Connectivity.pk API URL rejected (must be https on connectivity.pk); using default");
			return DEFAULT_CONNECTIVITY_API_URL;
		}
		url.search = "";
		url.hash = "";
		return url.toString();
	} catch {
		return DEFAULT_CONNECTIVITY_API_URL;
	}
}

/** Resolved gateway credentials (settings first, env fallback), or null when no token is configured. */
export function resolveConnectivityPkConfig(settings: ConnectivitySettings): ConnectivityPkConfig | null {
	const token = settings.connectivityApiKey.trim() || (process.env.CONNECTIVITY_API_KEY ?? "").trim();
	if (!token) {
		return null;
	}
	const instanceId = settings.connectivitySenderId.trim() || (process.env.CONNECTIVITY_SENDER_ID ?? "").trim() || (process.env.CONNECTIVITY_INSTANCE_ID ?? "").trim();
	const apiUrl = resolveConnectivityApiUrl(settings.connectivityApiUrl.trim() || (process.env.CONNECTIVITY_API_URL ?? "").trim());
	return { token, instanceId, apiUrl };
}

export function isConnectivityPkConfigured(settings: ConnectivitySettings): boolean {
	return resolveConnectivityPkConfig(settings) !== null;
}

const FAILURE_STATUS_WORDS = new Set(["error", "failed", "fail", "failure", "invalid", "rejected", "false"]);

function isFalsyFlag(value: unknown): boolean {
	return value === false || value === 0 || value === "false" || value === "0";
}

function snippet(value: unknown): string {
	if (typeof value === "string") {
		return value.slice(0, GATEWAY_ERROR_SNIPPET_CHARS);
	}
	try {
		return JSON.stringify(value).slice(0, GATEWAY_ERROR_SNIPPET_CHARS);
	} catch {
		return "gateway error";
	}
}

/**
 * Decide whether a gateway reply means "accepted for delivery". The
 * Connectivity.pk chat API follows the common instance/token WhatsApp API
 * shape: success is `{ "sent": "true", "message": "ok", "id": … }`, failure
 * is `{ "error": "…" }` / `{ "sent": "false", "message": "…" }` — sometimes
 * with HTTP 200. Also tolerates `{ status: "error" }` / `{ success: false }`
 * variants. A non-JSON 2xx body is accepted (older gateways reply "OK").
 */
export function parseConnectivityPkResponse(httpStatus: number, bodyText: string): ConnectivityPkSendResult {
	if (httpStatus >= HTTP_CLIENT_ERROR_MIN) {
		return {
			ok: false,
			status: httpStatus,
			error: `Gateway returned HTTP ${httpStatus}`,
			retryable: httpStatus >= HTTP_SERVER_ERROR_MIN || httpStatus === HTTP_TOO_MANY_REQUESTS,
		};
	}

	let parsed: unknown;
	try {
		parsed = bodyText.trim() ? JSON.parse(bodyText) : undefined;
	} catch {
		parsed = undefined;
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return { ok: true };
	}

	const body = parsed as Record<string, unknown>;
	const errorField = body.error ?? body.errors;
	if (errorField !== undefined && errorField !== null && errorField !== "" && errorField !== false) {
		return { ok: false, status: httpStatus, error: snippet(errorField), retryable: false };
	}
	if ("sent" in body && isFalsyFlag(body.sent)) {
		return { ok: false, status: httpStatus, error: snippet(body.message ?? "Message not sent"), retryable: false };
	}
	if ("success" in body && isFalsyFlag(body.success)) {
		return { ok: false, status: httpStatus, error: snippet(body.message ?? "Message not sent"), retryable: false };
	}
	const statusField = body.status;
	if (typeof statusField === "string" && FAILURE_STATUS_WORDS.has(statusField.trim().toLowerCase())) {
		return { ok: false, status: httpStatus, error: snippet(body.message ?? statusField), retryable: false };
	}
	if (typeof statusField === "number" && statusField >= HTTP_CLIENT_ERROR_MIN) {
		return { ok: false, status: httpStatus, error: snippet(body.message ?? `status ${statusField}`), retryable: statusField >= HTTP_SERVER_ERROR_MIN };
	}
	return { ok: true };
}

export interface ConnectivityPkMessage {
	/** Any common phone form — normalised to international digits. */
	to: string;
	body: string;
	/** Log label, e.g. `otp` / `order-dispatched`. */
	purpose: string;
}

/** Send one WhatsApp text. Never throws; the reply body is never logged (it can echo the message). */
export async function sendConnectivityPkMessage(config: ConnectivityPkConfig, message: ConnectivityPkMessage): Promise<ConnectivityPkSendResult> {
	const to = toInternationalDigits(message.to);
	const phoneMasked = maskPhone(to);
	const formParams = new URLSearchParams();
	formParams.append("instance_id", config.instanceId || "1");
	formParams.append("token", config.token);
	formParams.append("to", to);
	formParams.append("body", message.body);
	formParams.append("priority", "0");

	logger.info({ to: phoneMasked, instance_id: config.instanceId || "1", purpose: message.purpose }, "Dispatching WhatsApp message via Connectivity.pk");

	let result: ConnectivityPkSendResult;
	try {
		const response = await fetch(config.apiUrl, {
			method: "POST",
			headers: {
				"content-type": "application/x-www-form-urlencoded",
				Accept: "application/json",
				"X-Requested-With": "XMLHttpRequest",
			},
			body: formParams.toString(),
			cache: "no-store",
			signal: AbortSignal.timeout(CONNECTIVITY_TIMEOUT_MS),
		});
		const text = await response.text().catch(() => "");
		result = parseConnectivityPkResponse(response.status, text);
	} catch (error) {
		result = { ok: false, error: error instanceof Error ? error.message.slice(0, GATEWAY_ERROR_SNIPPET_CHARS) : "Gateway request failed", retryable: true };
	}

	if (result.ok) {
		logger.info({ phoneMasked, purpose: message.purpose }, "Connectivity.pk WhatsApp message accepted");
	} else {
		logger.error({ phoneMasked, purpose: message.purpose, status: result.status, error: result.error, retryable: result.retryable }, "Connectivity.pk WhatsApp message failed");
	}
	return result;
}
