/**
 * Runs after the `webServer` entries are up (Playwright starts web servers
 * first — which is why MongoDB + seed live in `support/stack.ts`).
 *
 * Fails fast, with a clear message, if the apps are not wired to the seeded
 * in-memory database — e.g. a reused dev server pointing at Atlas.
 */

import type { FullConfig } from "@playwright/test";

import { ADMIN_USERS } from "./seed";
import { closeDb, getDb } from "./support/db";
import { assertLoopbackMongoUri, MONGODB_URI, WEB_URL } from "./support/env";

export default async function globalSetup(_config: FullConfig): Promise<void> {
	assertLoopbackMongoUri(MONGODB_URI);

	const db = await getDb();
	const owner = await db.collection("users").findOne({ email: ADMIN_USERS.owner.email });
	if (!owner) {
		throw new Error(`E2E database at ${MONGODB_URI} is not seeded (no ${ADMIN_USERS.owner.email}).`);
	}
	await closeDb();

	const health = await fetch(`${WEB_URL}/api/health`).then((response) => response.json() as Promise<{ db?: string }>);
	if (health.db !== "up") {
		throw new Error(`Storefront at ${WEB_URL} reports db=${health.db ?? "unknown"} — is it running with the E2E environment?`);
	}
}
