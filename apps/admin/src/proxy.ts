import NextAuth from "next-auth";
import { authConfig } from "@/lib/authConfig";

/**
 * Auth proxy for the admin app (Auth.js).
 *
 * Renamed from `middleware.ts` per the Next 16 convention (the old file name
 * is deprecated); same pattern as `apps/web/src/proxy.ts`.
 */
const { auth } = NextAuth(authConfig);

export default auth;

export const config = {
	matcher: ["/((?!api|_next/static|_next/image|favicon\\.ico|manifest\\.json|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|woff2?|ttf)).*)"],
};
