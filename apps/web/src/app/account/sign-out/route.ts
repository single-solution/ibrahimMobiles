import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { safeRedirectPath } from "@store/shared";

import { signOut } from "@/lib/auth";
import { enforceSameOrigin } from "@/lib/api/sameOrigin";
import { CHAT_ANON_ID_COOKIE } from "@/lib/chat/anonymousSession";
import { getVerifiedCustomer } from "@/lib/server/customerSession";

const INQUIRY_THREAD_TOKEN_COOKIE = "inquiry_thread_token";

const isProduction = process.env.NODE_ENV === "production";

const ALL_STOREFRONT_AUTH_COOKIES = [
	// Custom storefront cookies configured in authConfig.ts
	"web.session-token",
	"__Secure-web.session-token",
	"web.csrf-token",
	"__Host-web.csrf-token",
	"web.callback-url",
	"__Secure-web.callback-url",
	// Standard Auth.js / NextAuth default cookie names
	"authjs.session-token",
	"__Secure-authjs.session-token",
	"next-auth.session-token",
	"__Secure-next-auth.session-token",
	"authjs.csrf-token",
	"__Host-authjs.csrf-token",
	"next-auth.csrf-token",
	"__Host-next-auth.csrf-token",
	"next-auth.callback-url",
	"__Secure-next-auth.callback-url",
	"authjs.callback-url",
	"__Secure-authjs.callback-url",
	// Anonymous chat and inquiry cookies
	CHAT_ANON_ID_COOKIE,
	INQUIRY_THREAD_TOKEN_COOKIE,
];

/** Only same-origin relative paths (no `//host`, no sign-out loop). */
function safeTarget(raw: string | null | undefined): string {
	return safeRedirectPath(raw, "/account/sign-in", { disallowPrefixes: ["/account/sign-out"] });
}

/** Clear every session / chat cookie and redirect (303 → the browser follows with GET). */
async function clearSessionAndRedirect(request: Request, redirectTo: string): Promise<Response> {
	const cookieStore = await cookies();

	// 1. Delete all matching cookies from server cookieStore
	for (const c of cookieStore.getAll()) {
		if (
			c.name.includes("session-token") ||
			c.name.includes("csrf-token") ||
			c.name.includes("callback-url") ||
			c.name.includes("authjs") ||
			c.name.includes("next-auth") ||
			c.name.includes("chat") ||
			c.name.includes("inquiry") ||
			ALL_STOREFRONT_AUTH_COOKIES.includes(c.name)
		) {
			cookieStore.delete(c.name);
		}
	}
	for (const name of ALL_STOREFRONT_AUTH_COOKIES) {
		cookieStore.delete(name);
	}

	try {
		await signOut({ redirectTo });
	} catch {
		// Auth.js may throw NEXT_REDIRECT internally, which is safe to swallow
	}

	const response = NextResponse.redirect(new URL(redirectTo, request.url), 303);
	// 2. Explicit deletion Set-Cookie headers force an immediate client purge.
	for (const name of ALL_STOREFRONT_AUTH_COOKIES) {
		response.cookies.set(name, "", {
			path: "/",
			maxAge: 0,
			expires: new Date(0),
			httpOnly: true,
			secure: isProduction,
			sameSite: "lax",
		});
	}
	return response;
}

/**
 * Sign-out (A27) is a same-origin POST — the "Sign out" button submits a
 * form here. A cross-site `<img src>` / link can no longer log a customer out.
 */
export async function POST(request: Request) {
	const csrf = enforceSameOrigin(request);
	if (csrf) {
		return csrf;
	}
	let requested: string | null = null;
	try {
		const form = await request.formData();
		const value = form.get("to");
		requested = typeof value === "string" ? value : null;
	} catch {
		requested = new URL(request.url).searchParams.get("to");
	}
	return clearSessionAndRedirect(request, safeTarget(requested));
}

/**
 * GET never signs a *valid* session out — it shows a confirm page with the
 * POST form. It still clears a session that is already unusable (JWT whose
 * Customer is gone / bad claims): account pages redirect here for that, and
 * dropping a dead cookie is harmless, so it needs no CSRF protection.
 */
export async function GET(request: Request) {
	const to = safeTarget(new URL(request.url).searchParams.get("to"));
	const customer = await getVerifiedCustomer().catch(() => null);
	if (!customer) {
		return clearSessionAndRedirect(request, to);
	}
	const confirmUrl = new URL("/account/sign-out/confirm", request.url);
	confirmUrl.searchParams.set("to", to);
	return NextResponse.redirect(confirmUrl, 303);
}
