/**
 * Customer WhatsApp messages (order updates, back-in-stock alerts, …) over
 * the same Connectivity.pk transport and credentials as sign-in OTPs.
 * Server-only.
 *
 * `sendCustomerWhatsApp` never throws: callers fire it from `after()` or a
 * cron and only need `{ ok, error }`. It respects the store toggle
 * `customerWhatsAppNotificationsEnabled` and silently skips when
 * Connectivity.pk isn't configured. A failed gateway send is queued in the
 * `NotificationOutbox` (retried with backoff by `/api/cron/notifications`)
 * unless `queueOnFailure: false` — the outbox worker itself passes that.
 */

import type { IntegrationSettingsValues } from "../integration/integrationSettingsSchema";
import { logger } from "../logger";
import { maskPhone } from "../mask";
import { phoneFingerprint, toInternationalDigits } from "../phone";
import type { StoreSettings } from "../storeSettings";

import { isConnectivityPkConfigured, resolveConnectivityPkConfig, sendConnectivityPkMessage } from "./connectivityPk";

export interface SendCustomerWhatsAppInput {
	/** Customer phone in any common form. */
	phone: string;
	text: string;
	/** Message kind for logs / outbox, e.g. `order-dispatched`, `back-in-stock`. */
	kind: string;
	/** Queue a failed send for retry (default true). */
	queueOnFailure?: boolean;
}

export type CustomerWhatsAppSkipReason = "disabled" | "not-configured" | "invalid-phone" | "empty-message";

export type SendCustomerWhatsAppResult = { ok: true } | { ok: false; error: CustomerWhatsAppSkipReason | string; skipped?: boolean; queued?: boolean };

const SKIP_REASONS: ReadonlySet<string> = new Set<CustomerWhatsAppSkipReason>(["disabled", "not-configured", "invalid-phone", "empty-message"]);

/** True for results that mean "intentionally not sent" rather than a delivery failure. */
export function isCustomerWhatsAppSkip(result: SendCustomerWhatsAppResult): boolean {
	return !result.ok && SKIP_REASONS.has(result.error);
}

/** Customer notifications are live only when the store toggle is on AND Connectivity.pk has credentials. */
export function isCustomerWhatsAppNotificationsActive(
	settings: Pick<StoreSettings, "customerWhatsAppNotificationsEnabled">,
	integration: Pick<IntegrationSettingsValues, "connectivityApiKey" | "connectivitySenderId" | "connectivityApiUrl">,
): boolean {
	return settings.customerWhatsAppNotificationsEnabled && isConnectivityPkConfigured(integration);
}

export async function sendCustomerWhatsApp(input: SendCustomerWhatsAppInput): Promise<SendCustomerWhatsAppResult> {
	const text = input.text.trim();
	const phoneMasked = maskPhone(input.phone);
	if (!text) {
		return { ok: false, error: "empty-message", skipped: true };
	}
	if (!phoneFingerprint(input.phone)) {
		logger.warn({ phoneMasked, kind: input.kind }, "Customer WhatsApp skipped — invalid phone");
		return { ok: false, error: "invalid-phone", skipped: true };
	}
	const phone = toInternationalDigits(input.phone);

	try {
		const db = await import("@store/db");
		const [integration, settings] = await Promise.all([db.getIntegrationSettings(), db.getStoreSettings()]);
		if (!settings.customerWhatsAppNotificationsEnabled) {
			return { ok: false, error: "disabled", skipped: true };
		}
		const config = resolveConnectivityPkConfig(integration);
		if (!config) {
			logger.debug({ phoneMasked, kind: input.kind }, "Customer WhatsApp skipped — Connectivity.pk not configured");
			return { ok: false, error: "not-configured", skipped: true };
		}

		const result = await sendConnectivityPkMessage(config, { to: phone, body: text, purpose: `customer-${input.kind}` });
		if (result.ok) {
			return { ok: true };
		}

		let queued = false;
		if (input.queueOnFailure !== false) {
			queued = await db
				.enqueueOutboxNotification({ channel: "whatsapp", kind: input.kind, payload: { phone, text }, lastError: result.error })
				.then(() => true)
				.catch((error: unknown) => {
					logger.error({ error, phoneMasked, kind: input.kind }, "Customer WhatsApp: failed to queue retry");
					return false;
				});
		}
		return { ok: false, error: result.error, queued };
	} catch (error) {
		logger.error({ error, phoneMasked, kind: input.kind }, "Customer WhatsApp send crashed");
		return { ok: false, error: error instanceof Error ? error.message : "unexpected error" };
	}
}
