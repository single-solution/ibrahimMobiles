#!/usr/bin/env node
/**
 * Re-encrypt every stored secret (integration credentials, admin TOTP
 * secrets) under the current SETTINGS_ENCRYPTION_KEY.
 *
 * Rotation runbook (docs/go-live.md → "Rotate the settings encryption key"):
 *   1. Generate a new key:  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 *   2. On BOTH apps set SETTINGS_ENCRYPTION_KEY_PREVIOUS=<old key>, SETTINGS_ENCRYPTION_KEY=<new key>
 *      (optional SETTINGS_ENCRYPTION_KEY_ID=<label, e.g. 2026-10>) and redeploy — reads keep working
 *      with either key.
 *   3. node scripts/rotate-settings-key.mjs --dry-run   # report what would change
 *      node scripts/rotate-settings-key.mjs             # rewrite as enc:v2:<new key id>:…
 *   4. Remove SETTINGS_ENCRYPTION_KEY_PREVIOUS from both apps and redeploy.
 *
 * Idempotent. Also encrypts legacy plaintext secrets once a key is set.
 * Reads MONGODB_URI and SETTINGS_ENCRYPTION_KEY* from the environment,
 * falling back to ../.env.local.
 */
import mongoose from "mongoose";

import { hasFlag, importRepoTs, loadEnvLocal, requireMongoUri } from "./lib/scriptEnv.mjs";

const isDryRun = hasFlag("dry-run");

async function main() {
	loadEnvLocal(["SETTINGS_ENCRYPTION_KEY", "SETTINGS_ENCRYPTION_KEY_ID", "SETTINGS_ENCRYPTION_KEY_PREVIOUS"]);
	const uri = requireMongoUri();
	const { rotateSettingsEncryption } = await importRepoTs("packages/db/src/settingsKeyRotation.ts");
	await mongoose.connect(uri, { autoIndex: false, autoCreate: false });

	const report = await rotateSettingsEncryption({ dryRun: isDryRun });
	const verb = isDryRun ? "would re-encrypt" : "re-encrypted";
	console.log(`Current key id: ${report.keyId}`);
	console.log(`Integration secrets ${verb}: ${report.settingsRewritten.length ? report.settingsRewritten.join(", ") : "none"}`);
	console.log(
		`Plaintext integration secrets ${isDryRun ? "would be encrypted" : "encrypted"}: ${report.settingsPlaintextEncrypted.length ? report.settingsPlaintextEncrypted.join(", ") : "none"}`,
	);
	console.log(`Admin 2FA secrets ${verb}: ${report.usersRewritten} user(s)`);
	console.log(`Already current: ${report.upToDate}`);
	if (report.failures.length > 0) {
		console.error("\nCould not decrypt (set SETTINGS_ENCRYPTION_KEY_PREVIOUS to the key they were written with):");
		for (const failure of report.failures) {
			console.error(`  ✗ ${failure}`);
		}
		process.exitCode = 1;
		return;
	}
	console.log(isDryRun ? "\nDry run complete — no changes written." : "\nRotation complete. You can now remove SETTINGS_ENCRYPTION_KEY_PREVIOUS.");
}

main()
	.catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await mongoose.disconnect();
	});
