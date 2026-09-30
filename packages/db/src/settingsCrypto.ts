import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { logger } from "@store/shared";

/**
 * AES-256-GCM encryption for secrets at rest (integration credentials, admin
 * TOTP secrets) with key rotation.
 *
 * Formats (base64 parts):
 *  - `enc:v2:<keyId>:<iv>:<tag>:<ciphertext>` — current writer.
 *  - `enc:v1:<iv>:<tag>:<ciphertext>` — legacy (no key id); still decrypted.
 *
 * Keys (env, each 64 hex chars or base64 of 32 bytes):
 *  - `SETTINGS_ENCRYPTION_KEY` — current key; all new writes use it.
 *  - `SETTINGS_ENCRYPTION_KEY_ID` — optional label for the current key
 *    (`[A-Za-z0-9_-]{1,32}`); defaults to a short SHA-256 fingerprint.
 *  - `SETTINGS_ENCRYPTION_KEY_PREVIOUS` — the key being rotated out; read-only.
 *
 * Rotation: set PREVIOUS = old key, KEY = new key, deploy both apps, run
 * `node scripts/rotate-settings-key.mjs`, then remove PREVIOUS.
 *
 * `aad` binds a ciphertext to its slot (e.g. the Setting key) so it cannot
 * be swapped onto another field.
 */

export const ENCRYPTED_V1_PREFIX = "enc:v1:";
export const ENCRYPTED_V2_PREFIX = "enc:v2:";

const AES_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const HEX_KEY_PATTERN = /^[0-9a-f]{64}$/i;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const FINGERPRINT_HEX_CHARS = 12;

export interface SettingsKey {
	id: string;
	key: Buffer;
}

export interface SettingsKeyring {
	current: SettingsKey | null;
	previous: SettingsKey | null;
}

const warned = new Set<string>();
function warnOnce(code: string, message: string, level: "warn" | "error" = "warn"): void {
	if (warned.has(code)) {
		return;
	}
	warned.add(code);
	logger[level](message);
}

export function parseSettingsKey(raw: string | undefined): Buffer | null {
	const trimmed = raw?.trim();
	if (!trimmed) {
		return null;
	}
	const key = HEX_KEY_PATTERN.test(trimmed) ? Buffer.from(trimmed, "hex") : Buffer.from(trimmed, "base64");
	return key.length === AES_KEY_BYTES ? key : null;
}

export function settingsKeyFingerprint(key: Buffer): string {
	return createHash("sha256").update(key).digest("hex").slice(0, FINGERPRINT_HEX_CHARS);
}

/** Read the keyring from env (pass `env` in tests). */
export function resolveSettingsKeyring(env: NodeJS.ProcessEnv = process.env): SettingsKeyring {
	const rawCurrent = env.SETTINGS_ENCRYPTION_KEY?.trim();
	const currentKey = parseSettingsKey(rawCurrent);
	if (!rawCurrent && env.NODE_ENV === "production") {
		warnOnce("missing", "SETTINGS_ENCRYPTION_KEY is not set — integration secrets are stored in plaintext");
	} else if (rawCurrent && !currentKey) {
		warnOnce("invalid", "SETTINGS_ENCRYPTION_KEY must be 32 bytes (64 hex chars or base64) — ignoring it", "error");
	}
	const rawPrevious = env.SETTINGS_ENCRYPTION_KEY_PREVIOUS?.trim();
	const previousKey = parseSettingsKey(rawPrevious);
	if (rawPrevious && !previousKey) {
		warnOnce("invalid-previous", "SETTINGS_ENCRYPTION_KEY_PREVIOUS must be 32 bytes (64 hex chars or base64) — ignoring it", "error");
	}
	const configuredId = env.SETTINGS_ENCRYPTION_KEY_ID?.trim();
	if (configuredId && !KEY_ID_PATTERN.test(configuredId)) {
		warnOnce("invalid-id", "SETTINGS_ENCRYPTION_KEY_ID must match [A-Za-z0-9_-]{1,32} — using the key fingerprint", "error");
	}
	const currentId = configuredId && KEY_ID_PATTERN.test(configuredId) ? configuredId : currentKey ? settingsKeyFingerprint(currentKey) : "";
	return {
		current: currentKey ? { id: currentId, key: currentKey } : null,
		previous: previousKey && (!currentKey || !previousKey.equals(currentKey)) ? { id: settingsKeyFingerprint(previousKey), key: previousKey } : null,
	};
}

export function isEncryptedSecret(value: unknown): value is string {
	return typeof value === "string" && (value.startsWith(ENCRYPTED_V2_PREFIX) || value.startsWith(ENCRYPTED_V1_PREFIX));
}

/** Encrypt with the current key; `null` when no valid key is configured. */
export function encryptSecret(plaintext: string, aad: string, keyring: SettingsKeyring = resolveSettingsKeyring()): string | null {
	const current = keyring.current;
	if (!current) {
		return null;
	}
	const iv = randomBytes(GCM_IV_BYTES);
	const cipher = createCipheriv("aes-256-gcm", current.key, iv);
	cipher.setAAD(Buffer.from(aad, "utf8"));
	const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
	const tag = cipher.getAuthTag();
	return `${ENCRYPTED_V2_PREFIX}${current.id}:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

interface ParsedSecret {
	version: 1 | 2;
	keyId?: string;
	iv: string;
	tag: string;
	data: string;
}

function parseEncryptedSecret(value: string): ParsedSecret | null {
	if (value.startsWith(ENCRYPTED_V2_PREFIX)) {
		const [keyId, iv, tag, data] = value.slice(ENCRYPTED_V2_PREFIX.length).split(":");
		return keyId && iv && tag && data !== undefined ? { version: 2, keyId, iv, tag, data } : null;
	}
	if (value.startsWith(ENCRYPTED_V1_PREFIX)) {
		const [iv, tag, data] = value.slice(ENCRYPTED_V1_PREFIX.length).split(":");
		return iv && tag && data !== undefined ? { version: 1, iv, tag, data } : null;
	}
	return null;
}

function tryDecrypt(parsed: ParsedSecret, key: Buffer, aad: string): string | null {
	try {
		const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parsed.iv, "base64"));
		decipher.setAAD(Buffer.from(aad, "utf8"));
		decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
		return Buffer.concat([decipher.update(Buffer.from(parsed.data, "base64")), decipher.final()]).toString("utf8");
	} catch {
		return null;
	}
}

/** Candidate keys, most likely first: a v2 id match, then current, then previous. */
function candidateKeys(parsed: ParsedSecret, keyring: SettingsKeyring): SettingsKey[] {
	const keys = [keyring.current, keyring.previous].filter((entry): entry is SettingsKey => entry !== null);
	if (parsed.version === 2 && parsed.keyId) {
		keys.sort((a, b) => Number(b.id === parsed.keyId) - Number(a.id === parsed.keyId));
	}
	return keys;
}

/**
 * Decrypt a v1 / v2 value with the current or previous key. Returns `null`
 * when the value is malformed, no key matches, or authentication fails.
 */
export function decryptSecret(value: string, aad: string, keyring: SettingsKeyring = resolveSettingsKeyring()): string | null {
	const parsed = parseEncryptedSecret(value);
	if (!parsed) {
		return null;
	}
	for (const candidate of candidateKeys(parsed, keyring)) {
		const plaintext = tryDecrypt(parsed, candidate.key, aad);
		if (plaintext !== null) {
			return plaintext;
		}
	}
	return null;
}

/** True when a stored secret is not v2 under the current key id (i.e. rotation should rewrite it). */
export function secretNeedsReencryption(value: unknown, keyring: SettingsKeyring = resolveSettingsKeyring()): boolean {
	if (!isEncryptedSecret(value) || !keyring.current) {
		return false;
	}
	const parsed = parseEncryptedSecret(value);
	return !parsed || parsed.version !== 2 || parsed.keyId !== keyring.current.id;
}

/**
 * Re-encrypt a stored secret under the current key. Returns the new value,
 * or `null` when it is already current or cannot be decrypted.
 */
export function reencryptSecret(value: string, aad: string, keyring: SettingsKeyring = resolveSettingsKeyring()): string | null {
	if (!secretNeedsReencryption(value, keyring)) {
		return null;
	}
	const plaintext = decryptSecret(value, aad, keyring);
	if (plaintext === null) {
		return null;
	}
	return encryptSecret(plaintext, aad, keyring);
}
