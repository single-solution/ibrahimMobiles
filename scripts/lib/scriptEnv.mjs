/**
 * Shared helpers for the ops scripts in `scripts/`.
 *
 *  - `loadEnvLocal(keys)` fills missing env vars from the repo-root
 *    `.env.local` (real env always wins), like migrate-order-indexes.mjs.
 *  - `importStoreDb()` loads the TypeScript `@store/db` package (all models
 *    register on the shared mongoose instance) through `jiti`, which is
 *    already in the workspace tree (eslint / tailwind dependency) — no build
 *    step, no new dependency.
 *  - `hasFlag(name)` / `flagValue(name)` parse `--flag` / `--flag=value`.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const repoRoot = resolve(scriptsDir, "..");

function stripQuotes(value) {
	if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
		return value.slice(1, -1);
	}
	return value;
}

/** Load `keys` from `.env.local` when they are not already set. `keys` omitted = all keys. */
export function loadEnvLocal(keys) {
	const envLocalPath = resolve(repoRoot, ".env.local");
	if (!existsSync(envLocalPath)) {
		return;
	}
	const wanted = keys ? new Set(keys) : undefined;
	for (const line of readFileSync(envLocalPath, "utf8").split("\n")) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) {
			continue;
		}
		const separator = trimmed.indexOf("=");
		if (separator <= 0) {
			continue;
		}
		const key = trimmed.slice(0, separator).trim();
		if ((wanted && !wanted.has(key)) || process.env[key] !== undefined) {
			continue;
		}
		process.env[key] = stripQuotes(trimmed.slice(separator + 1).trim());
	}
}

export function requireMongoUri() {
	loadEnvLocal(["MONGODB_URI"]);
	const uri = process.env.MONGODB_URI;
	if (!uri) {
		console.error("MONGODB_URI is not set (env or .env.local).");
		process.exit(2);
	}
	return uri;
}

export function hasFlag(name) {
	return process.argv.includes(`--${name}`);
}

export function flagValue(name) {
	const prefix = `--${name}=`;
	const match = process.argv.find((argument) => argument.startsWith(prefix));
	return match ? match.slice(prefix.length) : undefined;
}

/** Import a TypeScript module from the repo (path relative to the repo root). */
export async function importRepoTs(relativePath) {
	const { createJiti } = await import("jiti");
	const jiti = createJiti(import.meta.url);
	return jiti.import(resolve(repoRoot, relativePath));
}

/** Import `@store/db` (registers every model on the shared mongoose instance). */
export async function importStoreDb() {
	return importRepoTs("packages/db/src/index.ts");
}
