/**
 * Shared Playwright fixtures + page helpers.
 *
 *   - Every test gets its own synthetic client IP (`x-e2e-client-ip`, which
 *     the apps trust via `CLIENT_IP_HEADER`), so per-IP rate limits (OTP send,
 *     login, placements) never bleed between tests or retries.
 *   - Requests to anything other than the two local apps are blocked — the
 *     suite is hermetic (no pixels, fonts or CDNs), and the consent spec can
 *     assert the Meta pixel is never requested.
 *   - A "rejected" consent cookie is pre-set so the banner doesn't cover
 *     controls; the consent spec opts out with `test.use({ consentCookie: false })`.
 */

import { randomInt } from "node:crypto";

import { expect, test as base, type Page } from "@playwright/test";

import { ADMIN_USERS } from "../seed";
import { capturedOtpCode, resetOtpState } from "./db";
import { ADMIN_URL, WEB_URL } from "./env";

export const CLIENT_IP_HEADER = "x-e2e-client-ip";

interface Options {
	/** Pre-set the `consent` cookie (reject all). Default true. */
	consentCookie: boolean;
}

interface Fixtures {
	/** URLs of third-party requests the page attempted (all aborted). */
	blockedRequests: string[];
}

const LOCAL_ORIGINS = [WEB_URL, ADMIN_URL];

export const test = base.extend<Options & Fixtures>({
	consentCookie: [true, { option: true }],

	extraHTTPHeaders: async ({ extraHTTPHeaders }, use) => {
		await use({ ...extraHTTPHeaders, [CLIENT_IP_HEADER]: `198.18.${randomInt(0, 255)}.${randomInt(1, 255)}` });
	},

	blockedRequests: async ({}, use) => {
		await use([]);
	},

	context: async ({ context, consentCookie, blockedRequests }, use) => {
		await context.route(
			(url) => !LOCAL_ORIGINS.includes(url.origin) && url.protocol !== "data:" && url.protocol !== "blob:",
			async (route) => {
				blockedRequests.push(route.request().url());
				await route.abort("blockedbyclient");
			},
		);
		if (consentCookie) {
			const decidedAt = Math.floor(Date.now() / 1000);
			await context.addCookies([{ name: "consent", value: `v1.a0.m0.${decidedAt}`, domain: "localhost", path: "/", sameSite: "Lax" }]);
		}
		await use(context);
	},
});

export { expect };

/** First *visible* match — the PDP renders desktop + mobile-sticky variants of the same control. */
export function visible(page: Page, role: Parameters<Page["getByRole"]>[0], name: string | RegExp) {
	return page.getByRole(role, { name }).locator("visible=true").first();
}

/**
 * Complete the WhatsApp-OTP sign-in form (checkout panel or /account/sign-in)
 * using the code captured by the `e2e-capture` provider.
 */
export async function completeOtpSignIn(page: Page, phone: string): Promise<void> {
	await resetOtpState(phone);
	await page.getByLabel("WhatsApp number").fill(phone);
	await page.getByRole("button", { name: /^(Send OTP|Send code|Continue|Get code)/i }).click();
	const firstDigit = page.getByLabel("Digit 1 of 6");
	await expect(firstDigit).toBeVisible();
	let code: string | null = null;
	await expect
		.poll(async () => {
			code = await capturedOtpCode(phone);
			return code;
		}, { message: `OTP for ${phone} was never captured` })
		.toMatch(/^\d{6}$/);
	// Filling the first box distributes the code and auto-submits (onComplete).
	await firstDigit.fill(code!);
}

/** Sign a customer in from `/account/sign-in` and land on `/account`. */
export async function signInCustomer(page: Page, phone: string): Promise<void> {
	await page.goto("/account/sign-in");
	await completeOtpSignIn(page, phone);
	// Verification redirects off /account/sign-in once the session cookie is set.
	await expect(page).toHaveURL(/\/account\/?(?:[?#].*)?$/);
}

export type AdminRole = keyof typeof ADMIN_USERS;

/** Log into the admin app with the seeded credentials. */
export async function adminLogin(page: Page, role: AdminRole, callbackPath = "/"): Promise<void> {
	const user = ADMIN_USERS[role];
	await page.goto(`${ADMIN_URL}/login?callbackUrl=${encodeURIComponent(callbackPath)}`);
	// The login form sits in a Suspense boundary: the server can stream a hidden
	// pre-hydration copy, so target the visible field and re-fill until the
	// hydrated (controlled) inputs hold the values.
	const email = page.getByRole("textbox", { name: "Email", exact: true });
	const password = page.getByLabel("Password", { exact: true }).locator("visible=true");
	await expect(async () => {
		await email.fill(user.email);
		await password.fill(user.password);
		await expect(email).toHaveValue(user.email, { timeout: 500 });
		await expect(password).toHaveValue(user.password, { timeout: 500 });
	}).toPass();
	await page.getByRole("button", { name: "Sign in", exact: true }).click();
	await expect(page).not.toHaveURL(/\/login/);
}

/** Parse "Rs 12,345" style amounts. */
export function rupees(text: string): number {
	const digits = text.replace(/[^\d-]/g, "");
	return Number.parseInt(digits, 10);
}
