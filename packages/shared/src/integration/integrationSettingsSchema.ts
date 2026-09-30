/** Server-managed integration credentials — editable in Admin → Settings → Integrations. */

export type IntegrationOtpProvider = "auto" | "connectivity-pk" | "console";

export interface IntegrationSettingsValues {
	otpProvider: IntegrationOtpProvider;
	connectivityApiKey: string;
	connectivitySenderId: string;
	connectivityApiUrl: string;
	connectivityOtpMessage: string;

	smtpHost: string;
	smtpPort: string;
	smtpUser: string;
	smtpPass: string;
	smtpFrom: string;
	staffNotifyEmail: string;
	adminSiteUrl: string;

	awsS3Bucket: string;
	awsS3Region: string;
	awsAccessKeyId: string;
	awsSecretAccessKey: string;
	awsS3PublicUrlBase: string;
	/** S3-compatible endpoint (e.g. Cloudflare R2). Empty = native AWS S3. */
	awsS3Endpoint: string;
}

/**
 * Default OTP text. Placeholders: `{{brand}}` (store name from settings),
 * `{{code}}`, `{{minutes}}` (the real code lifetime).
 */
export const DEFAULT_OTP_MESSAGE_TEMPLATE = "Your {{brand}} verification code is {{code}}. Valid for {{minutes}} minutes. Do not share this code.";

export const INTEGRATION_SETTING_DEFAULTS: IntegrationSettingsValues = {
	otpProvider: "auto",
	connectivityApiKey: "",
	connectivitySenderId: "",
	connectivityApiUrl: "https://connectivity.pk/api/messages/chat",
	connectivityOtpMessage: DEFAULT_OTP_MESSAGE_TEMPLATE,

	smtpHost: "",
	smtpPort: "587",
	smtpUser: "",
	smtpPass: "",
	smtpFrom: "",
	staffNotifyEmail: "",
	adminSiteUrl: "",

	awsS3Bucket: "",
	awsS3Region: "",
	awsAccessKeyId: "",
	awsSecretAccessKey: "",
	awsS3PublicUrlBase: "",
	awsS3Endpoint: "",
};

export const INTEGRATION_SETTING_KEYS = Object.keys(INTEGRATION_SETTING_DEFAULTS) as Array<keyof IntegrationSettingsValues>;

const INTEGRATION_SETTING_DB_KEYS: Record<keyof IntegrationSettingsValues, string> = {
	otpProvider: "integration.otpProvider",
	connectivityApiKey: "integration.connectivityApiKey",
	connectivitySenderId: "integration.connectivitySenderId",
	connectivityApiUrl: "integration.connectivityApiUrl",
	connectivityOtpMessage: "integration.connectivityOtpMessage",

	smtpHost: "integration.smtpHost",
	smtpPort: "integration.smtpPort",
	smtpUser: "integration.smtpUser",
	smtpPass: "integration.smtpPass",
	smtpFrom: "integration.smtpFrom",
	staffNotifyEmail: "integration.staffNotifyEmail",
	adminSiteUrl: "integration.adminSiteUrl",

	awsS3Bucket: "integration.awsS3Bucket",
	awsS3Region: "integration.awsS3Region",
	awsAccessKeyId: "integration.awsAccessKeyId",
	awsSecretAccessKey: "integration.awsSecretAccessKey",
	awsS3PublicUrlBase: "integration.awsS3PublicUrlBase",
	awsS3Endpoint: "integration.awsS3Endpoint",
};

export function toIntegrationSettingKey(field: keyof IntegrationSettingsValues): string {
	return INTEGRATION_SETTING_DB_KEYS[field];
}

export function fromIntegrationSettingKey(key: string): keyof IntegrationSettingsValues | null {
	for (const field of INTEGRATION_SETTING_KEYS) {
		if (INTEGRATION_SETTING_DB_KEYS[field] === key) {
			return field;
		}
	}
	return null;
}

function trimSecret(value: unknown, maxLength: number): string | null {
	if (typeof value !== "string") {
		return null;
	}
	return value.trim().slice(0, maxLength);
}

export function coerceIntegrationSettingValue<K extends keyof IntegrationSettingsValues>(field: K, value: unknown): IntegrationSettingsValues[K] | null {
	switch (field) {
		case "otpProvider":
			if (value === "auto" || value === "connectivity-pk" || value === "console") {
				return value as IntegrationSettingsValues[K];
			}
			return null;
		case "connectivityApiKey":
			return trimSecret(value, 1_000) as IntegrationSettingsValues[K] | null;
		case "connectivitySenderId":
		case "connectivityApiUrl":
		case "smtpHost":
		case "smtpPort":
		case "smtpUser":
		case "smtpFrom":
			return trimSecret(value, 200) as IntegrationSettingsValues[K] | null;
		case "connectivityOtpMessage":
			return trimSecret(value, 500) as IntegrationSettingsValues[K] | null;
		case "smtpPass":
		case "awsSecretAccessKey":
			return trimSecret(value, 500) as IntegrationSettingsValues[K] | null;
		case "staffNotifyEmail":
		case "adminSiteUrl":
		case "awsS3PublicUrlBase":
		case "awsS3Endpoint":
			return trimSecret(value, 500) as IntegrationSettingsValues[K] | null;
		case "awsS3Bucket":
		case "awsS3Region":
		case "awsAccessKeyId":
			return trimSecret(value, 120) as IntegrationSettingsValues[K] | null;
		default:
			return null;
	}
}

/** Mask secrets before sending integration settings to the admin browser. */
export function toAdminIntegrationSettings(settings: IntegrationSettingsValues): IntegrationSettingsValues {
	return {
		...settings,
		connectivityApiKey: maskSecret(settings.connectivityApiKey),
		smtpPass: maskSecret(settings.smtpPass),
		awsSecretAccessKey: maskSecret(settings.awsSecretAccessKey),
	};
}

function maskSecret(value: string): string {
	const trimmed = value.trim();
	if (!trimmed) {
		return "";
	}
	if (trimmed.length <= 8) {
		return "••••••••";
	}
	return `${"•".repeat(Math.min(12, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

/** Preserve existing secret when admin submits a masked placeholder. */
export function mergeIntegrationSecretUpdate(field: keyof IntegrationSettingsValues, incoming: string, existing: string): string {
	const trimmed = incoming.trim();
	if (!trimmed || trimmed.includes("•")) {
		return existing;
	}
	return trimmed;
}
