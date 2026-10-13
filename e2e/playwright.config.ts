/**
 * Playwright E2E suite — storefront (desktop + Pixel 7), admin, and
 * cross-app order flows, against a throwaway in-memory MongoDB replica set.
 *
 *   npm run test:e2e          # production build + next start (CI default)
 *   E2E_DEV=1 npm run test:e2e   # next dev instead (faster locally)
 *   npm run test:e2e:ui       # Playwright UI mode
 *
 * See docs/setup.md → "E2E tests".
 */

import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

import { ADMIN_PORT, ADMIN_URL, appEnv, IS_DEV_MODE, STACK_URL, WEB_PORT, WEB_URL } from "./support/env";

const IS_CI = Boolean(process.env.CI);
const REPO_ROOT = path.resolve(__dirname, "..");
/** Reuse already-running stack/app servers (local iteration only — never in CI). */
const REUSE_SERVERS = !IS_CI && process.env.E2E_REUSE_SERVERS === "1";

function appServer(app: "web" | "admin", port: number, readyUrl: string) {
	return {
		command: IS_DEV_MODE ? `npx next dev --turbopack -p ${port}` : `npx next start -p ${port}`,
		cwd: path.join(REPO_ROOT, "apps", app),
		env: appEnv(app),
		url: readyUrl,
		reuseExistingServer: REUSE_SERVERS,
		timeout: 180_000,
		stdout: "pipe" as const,
		stderr: "pipe" as const,
	};
}

export default defineConfig({
	testDir: "./specs",
	outputDir: "./.results",
	fullyParallel: true,
	forbidOnly: IS_CI,
	retries: IS_CI ? 2 : 0,
	workers: IS_CI ? 2 : undefined,
	timeout: 60_000,
	expect: { timeout: 10_000 },
	reporter: IS_CI
		? [["github"], ["list"], ["html", { outputFolder: "./.report", open: "never" }]]
		: [["list"], ["html", { outputFolder: "./.report", open: "never" }]],
	globalSetup: "./global-setup.ts",
	use: {
		baseURL: WEB_URL,
		trace: IS_CI ? "on-first-retry" : "retain-on-failure",
		screenshot: "only-on-failure",
		video: "retain-on-failure",
		locale: "en-PK",
		timezoneId: "Asia/Karachi",
		actionTimeout: 15_000,
		navigationTimeout: 30_000,
	},
	projects: [
		{
			name: "setup",
			testDir: "./support",
			testMatch: /auth\.setup\.ts/,
		},
		{
			name: "storefront-desktop",
			testDir: "./specs/storefront",
			use: { ...devices["Desktop Chrome"] },
		},
		{
			name: "storefront-mobile",
			testDir: "./specs/storefront",
			use: { ...devices["Pixel 7"] },
		},
		{
			// Cross-app order flows mutate stock/orders — desktop only, one product per spec.
			name: "flows",
			testDir: "./specs/flows",
			dependencies: ["setup"],
			use: { ...devices["Desktop Chrome"] },
		},
		{
			name: "admin",
			testDir: "./specs/admin",
			dependencies: ["setup"],
			use: { ...devices["Desktop Chrome"], baseURL: ADMIN_URL },
		},
	],
	webServer: [
		{
			// MongoMemoryReplSet + seed + production builds; answers /ready when done.
			command: "npx jiti e2e/support/stack.ts",
			cwd: REPO_ROOT,
			url: `${STACK_URL}/ready`,
			reuseExistingServer: REUSE_SERVERS,
			timeout: 600_000,
			stdout: "pipe",
			stderr: "pipe",
		},
		appServer("web", WEB_PORT, `${WEB_URL}/api/health`),
		appServer("admin", ADMIN_PORT, `${ADMIN_URL}/login`),
	],
});
