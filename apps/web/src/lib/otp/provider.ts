/**
 * Pluggable OTP delivery provider.
 */

import { getIntegrationSettings } from "@store/db";
import { logger, maskPhone } from "@store/shared";

import { createConnectivityPkOtpProvider } from "@/lib/otp/connectivityPkProvider";
import { createE2eCaptureOtpProvider, E2E_OTP_PROVIDER_ID } from "@/lib/otp/e2eCaptureProvider";

export interface OtpDeliveryRequest {
	phoneFingerprint: string;
	phoneRaw: string;
	code: string;
	expiresInMinutes: number;
	brand: string;
}

export interface OtpProvider {
	readonly id: string;
	send(request: OtpDeliveryRequest): Promise<void>;
}

/**
 * Development-only delivery: prints the code to the server console. Hard
 * refuses in production so a misconfiguration can never leak codes into
 * production logs, even if some path below hands this provider out.
 */
const consoleProvider: OtpProvider = {
	id: "console",
	async send({ phoneRaw, code, expiresInMinutes, brand }) {
		if (process.env.NODE_ENV === "production") {
			throw new Error("Console OTP provider is disabled in production.");
		}
		// Plain console (not the pino logger) so redaction rules for `code`
		// don't hide it from the developer, and it never reaches log shipping.
		console.info(`[OTP] ${brand} verification code for ${maskPhone(phoneRaw)}: ${code} (valid ${expiresInMinutes} min, console fallback)`);
	},
};

export async function getOtpProvider(): Promise<OtpProvider> {
	const settings = await getIntegrationSettings();
	// E2E suite only — env-selected and fenced by several guards (throws when any fails).
	if ((process.env.OTP_PROVIDER ?? "").toLowerCase() === E2E_OTP_PROVIDER_ID) {
		return createE2eCaptureOtpProvider(settings);
	}
	const explicit = settings.otpProvider === "auto" ? (process.env.OTP_PROVIDER ?? "").toLowerCase() : settings.otpProvider;

	if (explicit === "connectivity-pk" || explicit === "connectivity" || explicit === "whatsapp") {
		const conn = createConnectivityPkOtpProvider(settings);
		if (!conn) {
			if (process.env.NODE_ENV !== "production") {
				logger.warn("Connectivity.pk selected but API Key is missing. Falling back to console OTP.");
				return consoleProvider;
			}
			throw new Error("Connectivity.pk WhatsApp OTP selected but API Key is missing in Admin → Settings → Integrations.");
		}
		return conn;
	}

	if (explicit === "console") {
		if (process.env.NODE_ENV === "production") {
			throw new Error("Console OTP provider is disabled in production. Configure Connectivity.pk under Admin → Settings → Integrations.");
		}
		return consoleProvider;
	}

	const conn = createConnectivityPkOtpProvider(settings);
	if (conn) {
		logger.info({ provider: conn.id }, "OTP provider auto-selected: Connectivity.pk WhatsApp Gateway");
		return conn;
	}

	if (process.env.NODE_ENV === "production") {
		throw new Error("OTP delivery is not configured. Add Connectivity.pk credentials in Admin → Settings → Integrations.");
	}
	return consoleProvider;
}
