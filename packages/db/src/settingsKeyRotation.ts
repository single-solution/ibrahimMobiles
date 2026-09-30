import { toIntegrationSettingKey } from "@store/shared";

import { adminTotpSecretAad, openTotpSecret } from "./adminSecurity";
import { connectDB } from "./connection";
import { INTEGRATION_SECRET_FIELDS } from "./integrationSettings";
import { Setting } from "./models/Setting";
import { User } from "./models/User";
import { encryptSecret, isEncryptedSecret, reencryptSecret, resolveSettingsKeyring, secretNeedsReencryption, type SettingsKeyring } from "./settingsCrypto";

/**
 * Re-encrypt every stored secret under the current `SETTINGS_ENCRYPTION_KEY`
 * (used by `scripts/rotate-settings-key.mjs`):
 *  - integration secrets (`Setting` `integration.<secret field>`): v1 / v2-old-key → v2-current;
 *    legacy plaintext secrets are encrypted too;
 *  - admin TOTP secrets (`User.twoFactorSecret` / `twoFactorPendingSecret`),
 *    including dev-only `plain:` values.
 * Idempotent; values already under the current key are skipped.
 */

export interface SettingsKeyRotationReport {
	keyId: string;
	settingsRewritten: string[];
	settingsPlaintextEncrypted: string[];
	usersRewritten: number;
	upToDate: number;
	failures: string[];
}

export async function rotateSettingsEncryption(options: { dryRun: boolean; keyring?: SettingsKeyring }): Promise<SettingsKeyRotationReport> {
	const keyring = options.keyring ?? resolveSettingsKeyring();
	if (!keyring.current) {
		throw new Error("SETTINGS_ENCRYPTION_KEY is not set (or invalid) — nothing to rotate to.");
	}
	await connectDB();
	const report: SettingsKeyRotationReport = { keyId: keyring.current.id, settingsRewritten: [], settingsPlaintextEncrypted: [], usersRewritten: 0, upToDate: 0, failures: [] };

	const secretKeys = [...INTEGRATION_SECRET_FIELDS].map((field) => toIntegrationSettingKey(field));
	const settings = await Setting.find({ key: { $in: secretKeys } })
		.select({ key: 1, value: 1 })
		.lean<Array<{ _id: unknown; key: string; value: unknown }>>();
	for (const doc of settings) {
		if (typeof doc.value !== "string" || doc.value === "") {
			continue;
		}
		if (!isEncryptedSecret(doc.value)) {
			const sealed = encryptSecret(doc.value, doc.key, keyring);
			if (sealed) {
				report.settingsPlaintextEncrypted.push(doc.key);
				if (!options.dryRun) {
					await Setting.updateOne({ _id: doc._id, value: doc.value }, { $set: { value: sealed } });
				}
			}
			continue;
		}
		if (!secretNeedsReencryption(doc.value, keyring)) {
			report.upToDate += 1;
			continue;
		}
		const next = reencryptSecret(doc.value, doc.key, keyring);
		if (!next) {
			report.failures.push(`${doc.key}: cannot decrypt with the current or previous key`);
			continue;
		}
		report.settingsRewritten.push(doc.key);
		if (!options.dryRun) {
			await Setting.updateOne({ _id: doc._id, value: doc.value }, { $set: { value: next } });
		}
	}

	const users = await User.find({ $or: [{ twoFactorSecret: { $type: "string" } }, { twoFactorPendingSecret: { $type: "string" } }] })
		.select("+twoFactorSecret +twoFactorPendingSecret")
		.lean<Array<{ _id: { toString(): string }; twoFactorSecret?: string; twoFactorPendingSecret?: string }>>();
	for (const user of users) {
		const userId = user._id.toString();
		const set: Record<string, string> = {};
		for (const field of ["twoFactorSecret", "twoFactorPendingSecret"] as const) {
			const stored = user[field];
			if (!stored) {
				continue;
			}
			if (isEncryptedSecret(stored) && !secretNeedsReencryption(stored, keyring)) {
				report.upToDate += 1;
				continue;
			}
			const plaintext = openTotpSecret(userId, stored);
			const sealed = plaintext ? encryptSecret(plaintext, adminTotpSecretAad(userId), keyring) : null;
			if (!sealed) {
				report.failures.push(`user ${userId} ${field}: cannot decrypt with the current or previous key`);
				continue;
			}
			set[field] = sealed;
		}
		if (Object.keys(set).length > 0) {
			report.usersRewritten += 1;
			if (!options.dryRun) {
				await User.updateOne({ _id: user._id }, { $set: set });
			}
		}
	}
	return report;
}
