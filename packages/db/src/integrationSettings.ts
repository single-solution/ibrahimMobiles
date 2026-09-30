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
import { decryptSecret, encryptSecret, isEncryptedSecret, resolveSettingsKeyring } from "./settingsCrypto";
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
 * AES-256-GCM ciphertext (`enc:v2:<keyId>:<iv>:<tag>:<ciphertext>`; legacy `enc:v1:…` still read)
 * when `SETTINGS_ENCRYPTION_KEY` is configured. The Setting key is bound as
 * AAD so a ciphertext can't be swapped onto a different field.
 */
export const INTEGRATION_SECRET_FIELDS: ReadonlySet<keyof IntegrationSettingsValues> = new Set<keyof IntegrationSettingsValues>([
	"connectivityApiKey",
	"smtpPass",
	"awsSecretAccessKey",
]);

export function isEncryptedSettingValue(value: unknown): value is string {
	return isEncryptedSecret(value);
}

/**
 * Encrypt a secret integration value for storage. Non-secret fields, empty
 * strings, already-encrypted values and "no key configured" all pass
 * through unchanged (plaintext — the pre-encryption behaviour). New values
 * are written as `enc:v2:<keyId>:…` with the current key (settingsCrypto.ts).
 */
export function encryptIntegrationSettingValue<K extends keyof IntegrationSettingsValues>(field: K, value: IntegrationSettingsValues[K]): IntegrationSettingsValues[K] | string {
	if (!INTEGRATION_SECRET_FIELDS.has(field) || typeof value !== "string" || value === "" || isEncryptedSettingValue(value)) {
		return value;
	}
	return encryptSecret(value, toIntegrationSettingKey(field)) ?? value;
}

/**
 * Decrypt a stored Setting value (`enc:v1` or `enc:v2`, current or previous
 * key). Legacy plaintext is returned as-is. A ciphertext that can't be
 * decrypted (missing / wrong key, tampering) resolves to `""` so the
 * integration reads as unconfigured — the raw ciphertext is never handed to
 * a provider as if it were a credential.
 */
export function decryptIntegrationSettingValue(settingKey: string, value: unknown): unknown {
	if (!isEncryptedSettingValue(value)) {
		return value;
	}
	const keyring = resolveSettingsKeyring();
	if (!keyring.current && !keyring.previous) {
		logger.error({ settingKey }, "integration-settings: encrypted value found but SETTINGS_ENCRYPTION_KEY is unavailable");
		return "";
	}
	const plaintext = decryptSecret(value, settingKey, keyring);
	if (plaintext === null) {
		logger.error({ settingKey }, "integration-settings: failed to decrypt value");
		return "";
	}
	return plaintext;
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
