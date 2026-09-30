import { createCipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { decryptSecret, encryptSecret, isEncryptedSecret, reencryptSecret, resolveSettingsKeyring, secretNeedsReencryption, settingsKeyFingerprint } from "./settingsCrypto";

const OLD_KEY = randomBytes(32).toString("hex");
const NEW_KEY = randomBytes(32).toString("base64");
const AAD = "integration.smtpPass";

function env(values: Record<string, string | undefined>): NodeJS.ProcessEnv {
	return { NODE_ENV: "test", ...values } as NodeJS.ProcessEnv;
}

/** Produce a legacy `enc:v1:` value exactly like the pre-rotation writer. */
function legacyV1(plaintext: string, hexKey: string, aad: string): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", Buffer.from(hexKey, "hex"), iv);
	cipher.setAAD(Buffer.from(aad, "utf8"));
	const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
	return `enc:v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${data.toString("base64")}`;
}

describe("settings key rotation", () => {
	it("writes v2 with the fingerprint key id by default", () => {
		const keyring = resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: OLD_KEY }));
		const stored = encryptSecret("hunter2", AAD, keyring);
		expect(stored).toMatch(new RegExp(`^enc:v2:${settingsKeyFingerprint(Buffer.from(OLD_KEY, "hex"))}:`));
		expect(isEncryptedSecret(stored)).toBe(true);
		expect(decryptSecret(stored!, AAD, keyring)).toBe("hunter2");
	});

	it("uses SETTINGS_ENCRYPTION_KEY_ID when valid", () => {
		const keyring = resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: OLD_KEY, SETTINGS_ENCRYPTION_KEY_ID: "2026-09" }));
		expect(encryptSecret("x", AAD, keyring)).toMatch(/^enc:v2:2026-09:/);
		const invalid = resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: OLD_KEY, SETTINGS_ENCRYPTION_KEY_ID: "bad id:" }));
		expect(invalid.current?.id).toBe(settingsKeyFingerprint(Buffer.from(OLD_KEY, "hex")));
	});

	it("decrypts v1 and v2 values written under the previous key after rotation", () => {
		const oldRing = resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: OLD_KEY, SETTINGS_ENCRYPTION_KEY_ID: "old-custom-id" }));
		const v2Old = encryptSecret("from-v2", AAD, oldRing)!;
		const v1Old = legacyV1("from-v1", OLD_KEY, AAD);
		const rotated = resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: NEW_KEY, SETTINGS_ENCRYPTION_KEY_PREVIOUS: OLD_KEY }));
		expect(decryptSecret(v2Old, AAD, rotated)).toBe("from-v2");
		expect(decryptSecret(v1Old, AAD, rotated)).toBe("from-v1");
		// Without the previous key the old ciphertexts are unreadable.
		const newOnly = resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: NEW_KEY }));
		expect(decryptSecret(v2Old, AAD, newOnly)).toBeNull();
	});

	it("re-encrypts only values not already under the current key", () => {
		const rotated = resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: NEW_KEY, SETTINGS_ENCRYPTION_KEY_PREVIOUS: OLD_KEY }));
		const v1Old = legacyV1("secret", OLD_KEY, AAD);
		expect(secretNeedsReencryption(v1Old, rotated)).toBe(true);
		const rewritten = reencryptSecret(v1Old, AAD, rotated)!;
		expect(rewritten.startsWith(`enc:v2:${rotated.current!.id}:`)).toBe(true);
		expect(secretNeedsReencryption(rewritten, rotated)).toBe(false);
		expect(reencryptSecret(rewritten, AAD, rotated)).toBeNull();
		const newOnly = resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: NEW_KEY }));
		expect(decryptSecret(rewritten, AAD, newOnly)).toBe("secret");
		expect(secretNeedsReencryption("plaintext", rotated)).toBe(false);
	});

	it("binds AAD and rejects tampering / malformed input", () => {
		const keyring = resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: OLD_KEY }));
		const stored = encryptSecret("hunter2", AAD, keyring)!;
		expect(decryptSecret(stored, "integration.other", keyring)).toBeNull();
		const parts = stored.split(":");
		const data = Buffer.from(parts[5] ?? "", "base64");
		data[0] = (data[0] ?? 0) ^ 0xff;
		parts[5] = data.toString("base64");
		expect(decryptSecret(parts.join(":"), AAD, keyring)).toBeNull();
		expect(decryptSecret("enc:v2:only", AAD, keyring)).toBeNull();
	});

	it("ignores an invalid previous key and a previous key equal to the current one", () => {
		expect(resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: OLD_KEY, SETTINGS_ENCRYPTION_KEY_PREVIOUS: "short" })).previous).toBeNull();
		expect(resolveSettingsKeyring(env({ SETTINGS_ENCRYPTION_KEY: OLD_KEY, SETTINGS_ENCRYPTION_KEY_PREVIOUS: OLD_KEY })).previous).toBeNull();
		expect(encryptSecret("x", AAD, resolveSettingsKeyring(env({})))).toBeNull();
	});
});
