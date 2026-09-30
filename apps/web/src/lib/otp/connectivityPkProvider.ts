/**
 * Connectivity.pk WhatsApp OTP delivery provider.
 *
 * Dispatches verification codes via Connectivity.pk WhatsApp REST API:
 * POST https://connectivity.pk/api/messages/chat
 * Parameters: instance_id, token, to, body, priority=0
 *
 * Parameters (including the token and the message containing the code) are
 * sent only in the form-encoded POST body — never in the query string, where
 * they'd land in gateway / proxy access logs.
 */

import type { IntegrationSettingsValues } from "@store/shared";
import { logger, maskPhone } from "@store/shared";
import type { OtpDeliveryRequest, OtpProvider } from "@/lib/otp/provider";

const DEFAULT_CONNECTIVITY_API_URL = "https://connectivity.pk/api/messages/chat";
const CONNECTIVITY_HOST = "connectivity.pk";
const CONNECTIVITY_TIMEOUT_MS = 12_000;
/** Max chars of a gateway error body carried into the thrown error / logs. */
const GATEWAY_ERROR_SNIPPET_CHARS = 200;

/**
 * Only allow https URLs on connectivity.pk (or a subdomain). Anything else —
 * a typo, or an admin pointing the gateway at an arbitrary host that would
 * then receive our token and every OTP — falls back to the default.
 */
function resolveConnectivityApiUrl(rawUrl: string): string {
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

function formatPakistanWhatsAppNumber(rawPhone: string): string {
	const digits = rawPhone.replace(/\D/g, "");
	if (digits.startsWith("92") && digits.length === 12) {
		return digits;
	}
	if (digits.startsWith("03") && digits.length === 11) {
		return `92${digits.slice(1)}`;
	}
	if (digits.startsWith("3") && digits.length === 10) {
		return `92${digits}`;
	}
	return digits;
}

class ConnectivityPkOtpProvider implements OtpProvider {
	readonly id = "connectivity-pk";
	private readonly token: string;
	private readonly instanceId: string;
	private readonly apiUrl: string;
	private readonly messageTemplate: string;

	constructor(settings: IntegrationSettingsValues) {
		this.token = settings.connectivityApiKey.trim() || (process.env.CONNECTIVITY_API_KEY ?? "").trim();
		this.instanceId = settings.connectivitySenderId.trim() || (process.env.CONNECTIVITY_SENDER_ID ?? "").trim() || (process.env.CONNECTIVITY_INSTANCE_ID ?? "").trim();

		this.apiUrl = resolveConnectivityApiUrl(settings.connectivityApiUrl.trim() || (process.env.CONNECTIVITY_API_URL ?? "").trim());

		this.messageTemplate = settings.connectivityOtpMessage.trim() || "Your Ibrahim Mobiles verification code is {{code}}. Valid for {{minutes}} minutes.";
	}

	async send({ phoneRaw, code, expiresInMinutes, brand }: OtpDeliveryRequest): Promise<void> {
		if (!this.token) {
			throw new Error("Connectivity.pk API Token is missing. Please enter it in Admin → Settings → Integrations.");
		}

		const formattedPhone = formatPakistanWhatsAppNumber(phoneRaw);
		const messageText = this.messageTemplate
			.replace(/\{\{code\}\}/g, code)
			.replace(/\{\{minutes\}\}/g, String(expiresInMinutes))
			.replace(/\{\{brand\}\}/g, brand);

		const formParams = new URLSearchParams();
		formParams.append("instance_id", this.instanceId || "1");
		formParams.append("token", this.token);
		formParams.append("to", formattedPhone);
		formParams.append("body", messageText);
		formParams.append("priority", "0");

		logger.info(
			{
				to: maskPhone(formattedPhone),
				instance_id: this.instanceId || "1",
				provider: this.id,
			},
			"[OTP] Dispatching WhatsApp OTP via Connectivity.pk",
		);

		const response = await fetch(this.apiUrl, {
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

		if (!response.ok) {
			const errorText = (await response.text().catch(() => "")).slice(0, GATEWAY_ERROR_SNIPPET_CHARS);
			logger.error(
				{
					status: response.status,
					statusText: response.statusText,
					phoneMasked: maskPhone(formattedPhone),
				},
				"Connectivity.pk WhatsApp OTP API call failed",
			);
			logger.debug({ status: response.status, body: errorText }, "Connectivity.pk error response body");
			throw new Error(`Connectivity.pk gateway returned status ${response.status}: ${response.statusText}`);
		}

		// Drain the body without logging it — gateway replies can echo the
		// recipient and message text.
		await response.text().catch(() => "");
		logger.info({ phoneMasked: maskPhone(formattedPhone), status: response.status }, "Connectivity.pk WhatsApp OTP delivered successfully");
	}
}

export function createConnectivityPkOtpProvider(settings: IntegrationSettingsValues): OtpProvider | null {
	const key = settings.connectivityApiKey.trim() || (process.env.CONNECTIVITY_API_KEY ?? "").trim();
	if (!key) {
		return null;
	}
	return new ConnectivityPkOtpProvider(settings);
}
