import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import {
	coerceIntegrationSettingValue,
	escapeRegex,
	fromIntegrationSettingKey,
	logger,
	MS_PER_MINUTE,
	INTEGRATION_SETTING_DEFAULTS,
	resolveIntegrationSettings,
	toIntegrationSettingKey,
	type IntegrationSettingsValues,
} from "@store/shared";

import { connectDB } from "./connection";
import { Setting } from "./models/Setting";

const CACHE_TTL_MS = MS_PER_MINUTE;

interface CacheEntry {
	value: IntegrationSettingsValues;
	expiresAt: number;
}

let cache: CacheEntry | null = null;
let inflight: Promise<IntegrationSettingsValues> | null = null;

interface SettingDocLean {
	key: string;
	value: unknown;
}

const INTEGRATION_KEY_PREFIX = "integration.";

/* ------------------------------------------------------------------------ */
/* Encryption at rest for secret-valued settings                             */
/* ------------------------------------------------------------------------ */

/**
 * Integration fields whose values are credentials. These are stored as
 * AES-256-GCM ciphertext (`enc:v1:<iv>:<tag>:<ciphertext>`, base64 parts)
 * when `SETTINGS_ENCRYPTION_KEY` is configured. The Setting key is bound as
 * AAD so a ciphertext can't be swapped onto a different field.
 */
export const INTEGRATION_SECRET_FIELDS: ReadonlySet<keyof IntegrationSettingsValues> = new Set<keyof IntegrationSettingsValues>([
	"connectivityApiKey",
	"smtpPass",
	"awsSecretAccessKey",
]);

const ENCRYPTED_VALUE_PREFIX = "enc:v1:";
const AES_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const HEX_KEY_PATTERN = /^[0-9a-f]{64}$/i;

let missingKeyWarned = false;
let invalidKeyWarned = false;

/** Parse `SETTINGS_ENCRYPTION_KEY` (64 hex chars or base64 of 32 bytes). */
function settingsEncryptionKey(): Buffer | null {
	const raw = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
	if (!raw) {
		if (!missingKeyWarned && process.env.NODE_ENV === "production") {
			missingKeyWarned = true;
			logger.warn("SETTINGS_ENCRYPTION_KEY is not set — integration secrets are stored in plaintext");
		}
		return null;
	}
	const key = HEX_KEY_PATTERN.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
	if (key.length !== AES_KEY_BYTES) {
		if (!invalidKeyWarned) {
			invalidKeyWarned = true;
			logger.error("SETTINGS_ENCRYPTION_KEY must be 32 bytes (64 hex chars or base64) — ignoring it");
		}
		return null;
	}
	return key;
}

export function isEncryptedSettingValue(value: unknown): value is string {
	return typeof value === "string" && value.startsWith(ENCRYPTED_VALUE_PREFIX);
}

/**
 * Encrypt a secret integration value for storage. Non-secret fields, empty
 * strings, already-encrypted values and "no key configured" all pass
 * through unchanged (plaintext — the pre-encryption behaviour).
 */
export function encryptIntegrationSettingValue<K extends keyof IntegrationSettingsValues>(field: K, value: IntegrationSettingsValues[K]): IntegrationSettingsValues[K] | string {
	if (!INTEGRATION_SECRET_FIELDS.has(field) || typeof value !== "string" || value === "" || isEncryptedSettingValue(value)) {
		return value;
	}
	const key = settingsEncryptionKey();
	if (!key) {
		return value;
	}
	const iv = randomBytes(GCM_IV_BYTES);
	const cipher = createCipheriv("aes-256-gcm", key, iv);
	cipher.setAAD(Buffer.from(toIntegrationSettingKey(field), "utf8"));
	const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
	const tag = cipher.getAuthTag();
	return `${ENCRYPTED_VALUE_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

/**
 * Decrypt a stored Setting value. Legacy plaintext is returned as-is. A
 * ciphertext that can't be decrypted (missing / wrong key, tampering)
 * resolves to `""` so the integration reads as unconfigured — the raw
 * ciphertext is never handed to a provider as if it were a credential.
 */
export function decryptIntegrationSettingValue(settingKey: string, value: unknown): unknown {
	if (!isEncryptedSettingValue(value)) {
		return value;
	}
	const key = settingsEncryptionKey();
	if (!key) {
		logger.error({ settingKey }, "integration-settings: encrypted value found but SETTINGS_ENCRYPTION_KEY is unavailable");
		return "";
	}
	const [ivPart, tagPart, dataPart] = value.slice(ENCRYPTED_VALUE_PREFIX.length).split(":");
	try {
		if (!ivPart || !tagPart || dataPart === undefined) {
			throw new Error("Malformed encrypted setting value");
		}
		const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64"));
		decipher.setAAD(Buffer.from(settingKey, "utf8"));
		decipher.setAuthTag(Buffer.from(tagPart, "base64"));
		return Buffer.concat([decipher.update(Buffer.from(dataPart, "base64")), decipher.final()]).toString("utf8");
	} catch (error) {
		logger.error({ settingKey, error: error instanceof Error ? error.message : String(error) }, "integration-settings: failed to decrypt value");
		return "";
	}
}

function decryptDocs(docs: SettingDocLean[]): SettingDocLean[] {
	return docs.map((doc) => (isEncryptedSettingValue(doc?.value) ? { ...doc, value: decryptIntegrationSettingValue(doc.key, doc.value) } : doc));
}

async function loadFromDb(): Promise<IntegrationSettingsValues> {
	return resolveIntegrationSettings(await loadRawIntegrationSettingsFromDb());
}

/** Like getIntegrationSettings but throws on Mongo failure — for callers that cache the result. */
export function getIntegrationSettingsOrThrow(): Promise<IntegrationSettingsValues> {
	return loadFromDb();
}

export async function getIntegrationSettings(): Promise<IntegrationSettingsValues> {
	if (cache && cache.expiresAt > Date.now()) {
		return cache.value;
	}

	if (inflight) {
		return inflight;
	}

	inflight = (async () => {
		try {
			const value = await loadFromDb();
			cache = { value, expiresAt: Date.now() + CACHE_TTL_MS };
			return value;
		} catch (error) {
			logger.error({ error }, "integration-settings: load failed, using env fallback");
			return resolveIntegrationSettings({ ...INTEGRATION_SETTING_DEFAULTS });
		} finally {
			inflight = null;
		}
	})();
	return inflight;
}

export function invalidateIntegrationSettingsCache(): void {
	cache = null;
}

/**
 * DB values layered on defaults (no env fallback), secrets decrypted. Rows
 * for retired fields (e.g. the removed PayFast / Rapid Gateway keys) no
 * longer map to a field and are skipped harmlessly.
 */
export async function loadRawIntegrationSettingsFromDb(): Promise<IntegrationSettingsValues> {
	await connectDB();
	const docs = await Setting.find({
		key: { $regex: `^${escapeRegex(INTEGRATION_KEY_PREFIX)}` },
	})
		.select({ key: 1, value: 1 })
		.lean<SettingDocLean[]>();

	const merged: IntegrationSettingsValues = { ...INTEGRATION_SETTING_DEFAULTS };
	for (const doc of decryptDocs(docs)) {
		const field = fromIntegrationSettingKey(doc?.key ?? "");
		if (!field) {
			continue;
		}
		const coerced = coerceIntegrationSettingValue(field, doc?.value);
		if (coerced === null) {
			continue;
		}
		(merged[field] as IntegrationSettingsValues[typeof field]) = coerced;
	}
	return merged;
}
