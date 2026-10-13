/**
 * NextAuth instance for the **admin app**.
 *
 * Single provider: email + password Credentials. There is no customer-otp
 * provider here, so even a forged request to this app's NextAuth endpoint
 * cannot mint a customer session — the provider literally doesn't exist
 * in this bundle.
 */

import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";

import { clearAdminLoginFailures, connectDB, getAdminLoginLockoutMs, openTotpSecret, recordAdminLoginFailure, User } from "@store/db";
import {
	LOGIN_RATE_LIMIT_ATTEMPTS,
	LOGIN_RATE_LIMIT_WINDOW_MS,
	checkRateLimit,
	clearRateLimit,
	decoyPasswordHash,
	getClientIp,
	logger,
	maskEmail,
	verifyPassword,
} from "@store/shared";
import { hashRecoveryCode, looksLikeRecoveryCode, verifyTotp } from "@store/shared/server";

import { authConfig } from "@/lib/authConfig";
import { recordAuthActivity } from "@/lib/services/activityLog";

const LOGIN_RATE_LIMIT_SCOPE = "admin:login";

/**
 * Error codes the login page understands (`signIn()` returns them as
 * `result.code`). None of them reveal whether an email exists: `2fa_*` is
 * only reached after a correct password, and `locked` applies to any email.
 */
class TwoFactorRequiredError extends CredentialsSignin {
	code = "2fa_required";
}
class TwoFactorInvalidError extends CredentialsSignin {
	code = "2fa_invalid";
}
class LoginLockedError extends CredentialsSignin {
	code = "locked";
}

type TwoFactorCheck = { ok: true; method: "totp" | "recovery"; recoveryCodesLeft?: number } | { ok: false };

/** Verify a TOTP (replay-safe, atomic step claim) or consume a recovery code. */
async function verifySecondFactor(userId: string, code: string): Promise<TwoFactorCheck> {
	if (looksLikeRecoveryCode(code)) {
		const hash = hashRecoveryCode(code);
		const updated = await User.findOneAndUpdate(
			{ _id: userId, twoFactorRecoveryCodeHashes: hash },
			{ $pull: { twoFactorRecoveryCodeHashes: hash } },
			{ returnDocument: "after", projection: { twoFactorRecoveryCodeHashes: 1 } },
		)
			.select("+twoFactorRecoveryCodeHashes")
			.lean<{ twoFactorRecoveryCodeHashes?: string[] }>();
		return updated ? { ok: true, method: "recovery", recoveryCodesLeft: updated.twoFactorRecoveryCodeHashes?.length ?? 0 } : { ok: false };
	}
	const record = await User.findById(userId).select("+twoFactorSecret +twoFactorLastUsedStep").lean<{ twoFactorSecret?: string; twoFactorLastUsedStep?: number }>();
	const secret = openTotpSecret(userId, record?.twoFactorSecret);
	if (!secret) {
		logger.error({ userId }, "Admin login: 2FA secret unreadable (check SETTINGS_ENCRYPTION_KEY / _PREVIOUS)");
		return { ok: false };
	}
	const step = verifyTotp(secret, code, { lastUsedStep: record?.twoFactorLastUsedStep ?? null });
	if (step === null) {
		return { ok: false };
	}
	// Claim the step atomically so the same code can't be replayed concurrently.
	const claimed = await User.updateOne(
		{ _id: userId, $or: [{ twoFactorLastUsedStep: { $exists: false } }, { twoFactorLastUsedStep: { $lt: step } }] },
		{ $set: { twoFactorLastUsedStep: step } },
	);
	return claimed.modifiedCount === 1 ? { ok: true, method: "totp" } : { ok: false };
}

export const { handlers, auth, signIn, signOut } = NextAuth({
	...authConfig,
	providers: [
		Credentials({
			name: "credentials",
			credentials: {
				email: { label: "Email", type: "email" },
				password: { label: "Password", type: "password" },
				totp: { label: "Authentication code", type: "text" },
			},
			async authorize(credentials, request) {
				if (!credentials?.email || !credentials?.password) {
					return null;
				}
				const email = String(credentials.email).toLowerCase().trim();
				const password = String(credentials.password);

				// Rate-limit BEFORE the hash verify so the slow compare isn't itself a
				// DoS vector. Key on (ip, email) so an attacker can't rotate emails
				// and a victim with a known email can't be locked out by a different
				// attacker IP.
				const ip = request instanceof Request ? getClientIp(request) : "unknown";
				const rateLimitKey = `${ip}:${email}`;
				const rateLimit = await checkRateLimit({
					scope: LOGIN_RATE_LIMIT_SCOPE,
					key: rateLimitKey,
					max: LOGIN_RATE_LIMIT_ATTEMPTS,
					windowMs: LOGIN_RATE_LIMIT_WINDOW_MS,
				});
				if (!rateLimit.isAllowed) {
					logger.warn({ ip, emailMasked: maskEmail(email), retryAfterMs: rateLimit.retryAfterMs }, "Admin login rate limit exceeded");
					return null;
				}

				// Per-email progressive lockout (any email — never reveals existence).
				const lockMs = await getAdminLoginLockoutMs(email);
				if (lockMs > 0) {
					logger.warn({ ip, emailMasked: maskEmail(email), lockMs }, "Admin login: email temporarily locked");
					throw new LoginLockedError();
				}

				await connectDB();
				// `+passwordHash` only adds the hidden hash to the default projection. Listing
				// other paths here would turn it into an inclusion projection and drop
				// name / role / email from the session and the audit entry.
				const user = await User.findOne({ email, isActive: true }).select("+passwordHash");
				if (!user) {
					// Run a real verify against a decoy hash so this branch takes the
					// same time as the "bad password" branch below — no account
					// enumeration via response timing.
					await verifyPassword(password, await decoyPasswordHash());
					await recordAdminLoginFailure(email);
					logger.info({ emailMasked: maskEmail(email), ip }, "Admin login: user not found or inactive");
					await recordAuthActivity({ fallbackLabel: maskEmail(email), action: "login_failed", detail: `Unknown or inactive account · IP ${ip}` });
					return null;
				}
				const auditUser = { id: user._id.toString(), name: user.name, role: user.role, isSuperAdmin: user.isSuperAdmin === true };

				const isValid = await verifyPassword(password, user.passwordHash);
				if (!isValid) {
					const { failures, lockMs: newLockMs } = await recordAdminLoginFailure(email);
					logger.info({ emailMasked: maskEmail(email), ip, failures }, "Admin login: bad password");
					await recordAuthActivity({
						user: auditUser,
						action: "login_failed",
						detail: `Wrong password (${failures} in a row${newLockMs > 0 ? `, locked ${Math.round(newLockMs / 60_000)} min` : ""}) · IP ${ip}`,
					});
					return null;
				}

				let secondFactorDetail = "";
				if (user.twoFactorEnabled === true) {
					const code = typeof credentials.totp === "string" ? credentials.totp.trim() : "";
					if (!code) {
						// Correct password — ask for the second step. Not a failure.
						throw new TwoFactorRequiredError();
					}
					const check = await verifySecondFactor(user._id.toString(), code);
					if (!check.ok) {
						const { failures } = await recordAdminLoginFailure(email);
						logger.info({ emailMasked: maskEmail(email), ip, failures }, "Admin login: bad 2FA code");
						await recordAuthActivity({ user: auditUser, action: "login_failed", detail: `Invalid two-factor code (${failures} in a row) · IP ${ip}` });
						throw new TwoFactorInvalidError();
					}
					secondFactorDetail = check.method === "recovery" ? ` · recovery code used (${check.recoveryCodesLeft ?? 0} left)` : " · two-factor";
				}

				await clearRateLimit(LOGIN_RATE_LIMIT_SCOPE, rateLimitKey, LOGIN_RATE_LIMIT_WINDOW_MS);
				await clearAdminLoginFailures(email);

				user.lastLoginAt = new Date();
				await user.save();
				await recordAuthActivity({ user: auditUser, action: "login", detail: `Signed in${secondFactorDetail} · IP ${ip}` });

				return {
					id: user._id.toString(),
					email: user.email,
					name: user.name,
					role: user.role,
					isSuperAdmin: user.isSuperAdmin === true,
					passwordChangedAtMs: user.passwordChangedAt?.getTime() ?? 0,
				};
			},
		}),
	],
	callbacks: {
		...authConfig.callbacks,
		async jwt({ token, user, trigger, session }) {
			if (user) {
				token.id = user.id as string;
				token.email = (user.email as string | undefined) ?? "";
				token.name = (user.name as string | undefined) ?? "";
				token.role = user.role;
				token.isSuperAdmin = user.isSuperAdmin === true;
				token.passwordChangedAtMs = user.passwordChangedAtMs ?? 0;
			}
			if (trigger === "update" && session?.user) {
				if (session.user.name) {
					token.name = session.user.name;
				}
				if (session.user.email) {
					token.email = session.user.email;
				}
			}
			return token;
		},
		async session({ session, token }) {
			session.user.id = token.id as string;
			session.user.email = (token.email as string | undefined) ?? "";
			session.user.name = (token.name as string | undefined) ?? "";
			session.user.role = token.role as typeof session.user.role;
			session.user.isSuperAdmin = token.isSuperAdmin === true;
			session.user.passwordChangedAtMs = (token.passwordChangedAtMs as number | undefined) ?? 0;
			return session;
		},
	},
});
