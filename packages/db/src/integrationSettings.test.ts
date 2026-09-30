import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { decryptIntegrationSettingValue, encryptIntegrationSettingValue, isEncryptedSettingValue } from "./integrationSettings";

const HEX_KEY = randomBytes(32).toString("hex");
const BASE64_KEY = randomBytes(32).toString("base64");

describe("integration settings encryption at rest", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("round-trips a secret with a hex key", () => {
		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", HEX_KEY);
		const stored = encryptIntegrationSettingValue("smtpPass", "hunter2");
		expect(isEncryptedSettingValue(stored)).toBe(true);
		expect(String(stored)).toMatch(/^enc:v2:[^:]+:[^:]+:[^:]+:[^:]+$/);
		expect(String(stored)).not.toContain("hunter2");
		expect(decryptIntegrationSettingValue("integration.smtpPass", stored)).toBe("hunter2");
	});

	it("round-trips with a base64 key and uses a fresh IV each time", () => {
		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", BASE64_KEY);
		const first = encryptIntegrationSettingValue("awsSecretAccessKey", "secret-value");
		const second = encryptIntegrationSettingValue("awsSecretAccessKey", "secret-value");
		expect(first).not.toBe(second);
		expect(decryptIntegrationSettingValue("integration.awsSecretAccessKey", first)).toBe("secret-value");
	});

	it("leaves non-secret fields, empty values and already-encrypted values unchanged", () => {
		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", HEX_KEY);
		expect(encryptIntegrationSettingValue("smtpHost", "smtp.example.com")).toBe("smtp.example.com");
		expect(encryptIntegrationSettingValue("smtpPass", "")).toBe("");
		const once = encryptIntegrationSettingValue("smtpPass", "x");
		expect(encryptIntegrationSettingValue("smtpPass", once as string)).toBe(once);
	});

	it("reads legacy plaintext values as-is", () => {
		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", HEX_KEY);
		expect(decryptIntegrationSettingValue("integration.smtpPass", "legacy-plaintext")).toBe("legacy-plaintext");
		expect(decryptIntegrationSettingValue("integration.smtpPort", 587)).toBe(587);
	});

	it("stores plaintext when no key is configured", () => {
		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "");
		expect(encryptIntegrationSettingValue("smtpPass", "plain")).toBe("plain");
	});

	it("ignores an invalid-length key", () => {
		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "too-short");
		expect(encryptIntegrationSettingValue("smtpPass", "plain")).toBe("plain");
	});

	it("resolves to empty string (never ciphertext) with a wrong or missing key", () => {
		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", HEX_KEY);
		const stored = encryptIntegrationSettingValue("smtpPass", "hunter2");

		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", randomBytes(32).toString("hex"));
		expect(decryptIntegrationSettingValue("integration.smtpPass", stored)).toBe("");

		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "");
		expect(decryptIntegrationSettingValue("integration.smtpPass", stored)).toBe("");
	});

	it("binds ciphertext to its setting key (no field swapping)", () => {
		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", HEX_KEY);
		const stored = encryptIntegrationSettingValue("smtpPass", "hunter2");
		expect(decryptIntegrationSettingValue("integration.awsSecretAccessKey", stored)).toBe("");
	});

	it("rejects tampered and malformed ciphertext", () => {
		vi.stubEnv("SETTINGS_ENCRYPTION_KEY", HEX_KEY);
		const stored = String(encryptIntegrationSettingValue("smtpPass", "hunter2"));
		const parts = stored.split(":");
		const data = Buffer.from(parts[4] ?? "", "base64");
		data[0] = (data[0] ?? 0) ^ 0xff;
		parts[4] = data.toString("base64");
		expect(decryptIntegrationSettingValue("integration.smtpPass", parts.join(":"))).toBe("");
		expect(decryptIntegrationSettingValue("integration.smtpPass", "enc:v1:garbage")).toBe("");
	});
});
