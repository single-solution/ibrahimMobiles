/**
 * Single source of truth for the E2E stack's ports, URLs and test-only
 * secrets. Imported by `playwright.config.ts`, the stack script and specs.
 *
 * Nothing here is a real credential: every value only works against the
 * throwaway in-memory MongoDB replica set the suite starts on a loopback port.
 */

import path from "node:path";

const DEFAULT_WEB_PORT = 3100;
const DEFAULT_ADMIN_PORT = 3101;
const DEFAULT_MONGO_PORT = 27517;
const DEFAULT_STACK_PORT = 3199;

function intFromEnv(name: string, fallback: number): number {
	const parsed = Number.parseInt(process.env[name] ?? "", 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const WEB_PORT = intFromEnv("E2E_WEB_PORT", DEFAULT_WEB_PORT);
export const ADMIN_PORT = intFromEnv("E2E_ADMIN_PORT", DEFAULT_ADMIN_PORT);
export const MONGO_PORT = intFromEnv("E2E_MONGO_PORT", DEFAULT_MONGO_PORT);
/** Readiness endpoint of `e2e/support/stack.ts` (Mongo up + seeded + apps built). */
export const STACK_PORT = intFromEnv("E2E_STACK_PORT", DEFAULT_STACK_PORT);

export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const ADMIN_URL = `http://localhost:${ADMIN_PORT}`;
export const STACK_URL = `http://127.0.0.1:${STACK_PORT}`;

/** Admin sessions saved by `support/auth.setup.ts` (git-ignored). */
export const AUTH_STATE = {
	owner: path.join(__dirname, "..", ".auth", "owner.json"),
	support: path.join(__dirname, "..", ".auth", "support.json"),
} as const;

export const MONGO_DB_NAME = "e2e-store";
export const MONGO_REPLSET = "e2e-rs";
export const MONGODB_URI = `mongodb://127.0.0.1:${MONGO_PORT}/${MONGO_DB_NAME}?replicaSet=${MONGO_REPLSET}`;

/** `E2E_DEV=1` → `next dev` (fast local iteration); default is `next build` + `next start`. */
export const IS_DEV_MODE = process.env.E2E_DEV === "1";
/** `E2E_SKIP_BUILD=1` → reuse the last production build in `apps/*\/.next`. */
export const SKIP_BUILD = process.env.E2E_SKIP_BUILD === "1";

/** Test-only secrets (never used outside the E2E stack). */
export const TEST_SECRETS = {
	AUTH_SECRET: "e2e-auth-secret-not-for-production-0123456789abcdef",
	REVALIDATE_SECRET: "e2e-revalidate-secret-0123456789",
	CRON_SECRET: "e2e-cron-secret-0123456789",
	// 32 zero-ish bytes, base64 — encrypts integration secrets / TOTP in the test DB only.
	SETTINGS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
} as const;

const LOOPBACK_MONGO = /^mongodb:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+\//;

/** Hard stop: the suite must never talk to a real database (e.g. Atlas from `.env.local`). */
export function assertLoopbackMongoUri(uri: string): void {
	if (!LOOPBACK_MONGO.test(uri)) {
		throw new Error(`E2E refuses to run against a non-loopback MongoDB URI (${uri.replace(/\/\/[^@]*@/, "//***@")}).`);
	}
}

/**
 * Environment for both Next apps. Every variable `.env.local` could supply is
 * set explicitly — Next never overrides an existing `process.env` key with a
 * `.env*` value, so the developer's Atlas URI / gateway keys can't leak in.
 */
export function appEnv(app: "web" | "admin"): Record<string, string> {
	assertLoopbackMongoUri(MONGODB_URI);
	const common: Record<string, string> = {
		...TEST_SECRETS,
		MONGODB_URI,
		AUTH_TRUST_HOST: "true",
		E2E_TEST_MODE: "1",
		OTP_PROVIDER: "e2e-capture",
		STOREFRONT_BASE_URL: WEB_URL,
		NEXT_PUBLIC_STOREFRONT_URL: WEB_URL,
		NEXT_PUBLIC_SITE_URL: WEB_URL,
		ADMIN_SITE_URL: ADMIN_URL,
		CANONICAL_HOST_REDIRECT: "off",
		// Specs send a per-test synthetic client IP (see support/fixtures.ts) so
		// per-IP rate limits never bleed between tests.
		CLIENT_IP_HEADER: "x-e2e-client-ip",
		ATLAS_SEARCH_ENABLED: "false",
		NEXT_TELEMETRY_DISABLED: "1",
		LOG_LEVEL: process.env.E2E_LOG_LEVEL ?? "warn",
		// Blank every optional integration so nothing reaches a real service.
		CONNECTIVITY_API_KEY: "",
		CONNECTIVITY_INSTANCE_ID: "",
		CONNECTIVITY_SENDER_ID: "",
		CONNECTIVITY_API_URL: "",
		SMTP_HOST: "",
		SMTP_USER: "",
		SMTP_PASS: "",
		STAFF_NOTIFY_EMAIL: "",
		AWS_S3_BUCKET: "",
		AWS_ACCESS_KEY_ID: "",
		AWS_SECRET_ACCESS_KEY: "",
		AWS_S3_PUBLIC_URL_BASE: "",
		AWS_S3_ENDPOINT: "",
		OPENAI_API_KEY: "",
		GOOGLE_AI_API_KEY: "",
		ANTHROPIC_API_KEY: "",
		REDIS_REST_URL: "",
		REDIS_REST_TOKEN: "",
		UPSTASH_REDIS_REST_URL: "",
		UPSTASH_REDIS_REST_TOKEN: "",
		INDEXNOW_KEY: "",
		MERCHANT_FEED_TOKEN: "",
		NEXT_OUTPUT: "",
		APP_NAME: app,
	};
	return {
		...common,
		AUTH_URL: app === "web" ? WEB_URL : ADMIN_URL,
	};
}
