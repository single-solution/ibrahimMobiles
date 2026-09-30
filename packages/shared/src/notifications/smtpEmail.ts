import { logger } from "../logger";
import { maskEmail } from "../mask";
import type { IntegrationSettingsValues } from "../integration/integrationSettingsSchema";

import { formatFromAddress, renderBrandedEmailHtml } from "./emailTemplate";

type SmtpSettings = Pick<IntegrationSettingsValues, "smtpHost" | "smtpPort" | "smtpUser" | "smtpPass" | "smtpFrom">;

export interface SendOutboundEmailInput {
	to: string;
	subject: string;
	text: string;
	/** HTML part. Defaults to the branded wrapper around `text`. */
	html?: string;
	from?: string;
	/** Defaults to the store's support email (Settings → Contact). */
	replyTo?: string;
	settings?: SmtpSettings;
	/** Queue a failed send in the notification outbox for retry (default false). */
	queueOnFailure?: boolean;
	/** Outbox label when queued. */
	kind?: string;
}

export type SendOutboundEmailResult = { ok: true } | { ok: false; error: "not-configured" | "invalid-recipient" | string; queued?: boolean };

type SmtpConfig = {
	host: string;
	port: number;
	user: string;
	pass: string;
	from: string;
};

/** Each SMTP phase gives up after this — a hung server must never stall a request or cron. */
const SMTP_TIMEOUT_MS = 10_000;
const DEFAULT_SMTP_PORT = 587;
const SMTPS_PORT = 465;

function parseSmtpPort(value: string | undefined): number {
	const port = Number(value?.trim() || String(DEFAULT_SMTP_PORT));
	return Number.isFinite(port) && port > 0 ? port : DEFAULT_SMTP_PORT;
}

function readSmtpConfig(settings?: SmtpSettings): SmtpConfig | null {
	const host = settings?.smtpHost?.trim() || process.env.SMTP_HOST?.trim();
	const user = settings?.smtpUser?.trim() || process.env.SMTP_USER?.trim();
	const pass = settings?.smtpPass?.trim() || process.env.SMTP_PASS?.trim();
	if (!host || !user || !pass) {
		return null;
	}
	const from = settings?.smtpFrom?.trim() || process.env.SMTP_FROM?.trim() || user;
	return {
		host,
		port: parseSmtpPort(settings?.smtpPort || process.env.SMTP_PORT),
		user,
		pass,
		from,
	};
}

async function resolveSmtpConfig(settings?: SmtpSettings): Promise<SmtpConfig | null> {
	let resolved = readSmtpConfig(settings);
	if (resolved) {
		return resolved;
	}
	try {
		const { getIntegrationSettings } = await import("@store/db");
		const integration = await getIntegrationSettings();
		resolved = readSmtpConfig(integration);
	} catch (error) {
		logger.warn({ error }, "SMTP: could not load integration settings");
	}
	return resolved;
}

interface EmailBranding {
	brand: string;
	supportEmail: string;
	supportPhone: string;
}

async function loadBranding(): Promise<EmailBranding> {
	try {
		const { getStoreSettings } = await import("@store/db");
		const settings = await getStoreSettings();
		return { brand: settings.siteName.trim(), supportEmail: settings.supportEmail.trim(), supportPhone: settings.supportPhone.trim() };
	} catch (error) {
		logger.warn({ error }, "SMTP: could not load store branding");
		return { brand: "", supportEmail: "", supportPhone: "" };
	}
}

/**
 * Send an email via SMTP (Gmail, Google Workspace, or any SMTP host) with a
 * text part and a branded HTML part. From name, Reply-To and branding come
 * from store settings. Never throws.
 */
export async function sendOutboundEmailDetailed(input: SendOutboundEmailInput): Promise<SendOutboundEmailResult> {
	const to = input.to.trim();
	if (!to) {
		return { ok: false, error: "invalid-recipient" };
	}

	const smtp = await resolveSmtpConfig(input.settings);
	if (!smtp) {
		logger.warn("Outbound email skipped — SMTP is not configured");
		return { ok: false, error: "not-configured" };
	}

	const branding = await loadBranding();
	const replyTo = input.replyTo?.trim() || branding.supportEmail || undefined;
	const html =
		input.html ??
		renderBrandedEmailHtml({ brand: branding.brand, subject: input.subject, text: input.text, footer: [branding.supportEmail, branding.supportPhone].filter(Boolean).join(" · ") });

	try {
		const nodemailer = await import("nodemailer");
		const transporter = nodemailer.createTransport({
			host: smtp.host,
			port: smtp.port,
			secure: smtp.port === SMTPS_PORT,
			auth: { user: smtp.user, pass: smtp.pass },
			connectionTimeout: SMTP_TIMEOUT_MS,
			greetingTimeout: SMTP_TIMEOUT_MS,
			socketTimeout: SMTP_TIMEOUT_MS,
		});

		await transporter.sendMail({
			from: formatFromAddress(input.from?.trim() || smtp.from, branding.brand),
			to,
			...(replyTo ? { replyTo } : {}),
			subject: input.subject,
			text: input.text,
			html,
		});
		return { ok: true };
	} catch (error) {
		const message = error instanceof Error ? error.message.slice(0, 300) : "SMTP send failed";
		logger.warn({ error: message, to: maskEmail(to) }, "SMTP email request failed");
		let queued = false;
		if (input.queueOnFailure) {
			try {
				const { enqueueOutboxNotification } = await import("@store/db");
				await enqueueOutboxNotification({
					channel: "email",
					kind: input.kind ?? "email",
					payload: { to, subject: input.subject, text: input.text, ...(input.html ? { html: input.html } : {}), ...(replyTo ? { replyTo } : {}) },
					lastError: message,
				});
				queued = true;
			} catch (queueError) {
				logger.error({ error: queueError, to: maskEmail(to) }, "SMTP: failed to queue retry");
			}
		}
		return { ok: false, error: message, queued };
	}
}

/** Boolean wrapper kept for existing callers. */
export async function sendOutboundEmail(input: SendOutboundEmailInput): Promise<boolean> {
	return (await sendOutboundEmailDetailed(input)).ok;
}

/** True when SMTP host + user + password are available (settings or env). */
export function isOutboundEmailConfigured(settings?: Pick<IntegrationSettingsValues, "smtpHost" | "smtpUser" | "smtpPass">): boolean {
	return readSmtpConfig(settings as IntegrationSettingsValues | undefined) !== null;
}
