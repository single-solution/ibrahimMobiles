/**
 * Connectivity.pk WhatsApp OTP delivery provider.
 *
 * Thin adapter over the shared gateway client in `@store/shared/server`
 * (`sendConnectivityPkMessage`) — the same transport and credentials the
 * customer order notifications use. The client posts form-encoded
 * parameters (never query-string), masks the phone in logs, and parses the
 * gateway's response body so an HTTP 200 carrying an error counts as a
 * failed delivery.
 */

import type { IntegrationSettingsValues } from "@store/shared";
import { DEFAULT_OTP_MESSAGE_TEMPLATE } from "@store/shared";
import { resolveConnectivityPkConfig, sendConnectivityPkMessage, type ConnectivityPkConfig } from "@store/shared/server";
import type { OtpDeliveryRequest, OtpProvider } from "@/lib/otp/provider";

class ConnectivityPkOtpProvider implements OtpProvider {
	readonly id = "connectivity-pk";
	private readonly config: ConnectivityPkConfig;
	private readonly messageTemplate: string;

	constructor(config: ConnectivityPkConfig, settings: IntegrationSettingsValues) {
		this.config = config;
		this.messageTemplate = settings.connectivityOtpMessage.trim() || DEFAULT_OTP_MESSAGE_TEMPLATE;
	}

	async send({ phoneRaw, code, expiresInMinutes, brand }: OtpDeliveryRequest): Promise<void> {
		const messageText = this.messageTemplate
			.replace(/\{\{code\}\}/g, code)
			.replace(/\{\{minutes\}\}/g, String(expiresInMinutes))
			.replace(/\{\{brand\}\}/g, brand);

		const result = await sendConnectivityPkMessage(this.config, { to: phoneRaw, body: messageText, purpose: "otp" });
		if (!result.ok) {
			throw new Error(`Connectivity.pk rejected the OTP message: ${result.error}`);
		}
	}
}

export function createConnectivityPkOtpProvider(settings: IntegrationSettingsValues): OtpProvider | null {
	const config = resolveConnectivityPkConfig(settings);
	if (!config) {
		return null;
	}
	return new ConnectivityPkOtpProvider(config, settings);
}
