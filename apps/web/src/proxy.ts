import NextAuth from "next-auth";
import { authConfig } from "@/lib/authConfig";

/**
 * Edge proxy for the storefront.
 *
 * Renamed from `middleware.ts` in Next 16 (the old name is now deprecated).
 *
 * Only `/account/**` is gated (see `authorized` in `authConfig`), so the proxy
 * runs only there — every other route skips the JWT decode entirely and stays
 * CDN/ISR-cacheable. Security headers / CSP live in `next.config.ts` `headers()`.
 */
const { auth } = NextAuth(authConfig);

export default auth;

export const config = {
	matcher: ["/account/:path*"],
};
