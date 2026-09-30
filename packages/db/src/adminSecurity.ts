import { logger } from "@store/shared";

import { connectDB } from "./connection";
import { Setting } from "./models/Setting";
import { USER_ROLES, type UserRole } from "./models/User";
import { decryptSecret, encryptSecret, isEncryptedSecret } from "./settingsCrypto";

/**
 * Admin sign-in security: the team 2FA policy (Setting
 * `security.require2faForRoles`) and sealing of per-user TOTP secrets with
 * the settings encryption keyring.
 */

export const REQUIRE_2FA_SETTING_KEY = "security.require2faForRoles";
const POLICY_CACHE_TTL_MS = 30_000;
/** Dev-only fallback marker when no SETTINGS_ENCRYPTION_KEY is configured. */
const PLAINTEXT_SECRET_PREFIX = "plain:";

export interface AdminSecurityPolicy {
	require2faForRoles: UserRole[];
}

let policyCache: { value: AdminSecurityPolicy; expiresAt: number } | null = null;

export function coerceRequire2faRoles(value: unknown): UserRole[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const allowed = new Set<string>(USER_ROLES);
	return [...new Set(value.filter((role): role is UserRole => typeof role === "string" && allowed.has(role)))];
}

export async function getAdminSecurityPolicy(): Promise<AdminSecurityPolicy> {
	if (policyCache && policyCache.expiresAt > Date.now()) {
		return policyCache.value;
	}
	try {
		await connectDB();
		const doc = await Setting.findOne({ key: REQUIRE_2FA_SETTING_KEY }).select({ value: 1 }).lean<{ value?: unknown }>();
		const value = { require2faForRoles: coerceRequire2faRoles(doc?.value) };
		policyCache = { value, expiresAt: Date.now() + POLICY_CACHE_TTL_MS };
		return value;
	} catch (error) {
		logger.error({ error: error instanceof Error ? error.message : String(error) }, "admin-security: policy load failed");
		return policyCache?.value ?? { require2faForRoles: [] };
	}
}

export async function setRequire2faForRoles(roles: unknown, updatedBy?: string): Promise<AdminSecurityPolicy> {
	const require2faForRoles = coerceRequire2faRoles(roles);
	await connectDB();
	await Setting.updateOne(
		{ key: REQUIRE_2FA_SETTING_KEY },
		{ $set: { value: require2faForRoles, group: "security", description: "Admin roles that must use two-factor sign-in", ...(updatedBy ? { updatedBy } : {}) } },
		{ upsert: true },
	);
	policyCache = null;
	return { require2faForRoles };
}

/** Whether the policy requires 2FA for this user (super-admins count as owners). */
export function isTwoFactorRequiredFor(user: { role: UserRole; isSuperAdmin?: boolean }, policy: AdminSecurityPolicy): boolean {
	return policy.require2faForRoles.includes(user.role) || (user.isSuperAdmin === true && policy.require2faForRoles.includes("owner"));
}

function totpAad(userId: string): string {
	return `user:${userId}:totp`;
}

/** Whether TOTP secrets can be encrypted (always true outside production when no key: dev fallback). */
export function canSealTotpSecrets(): boolean {
	return encryptSecret("probe", "probe") !== null || process.env.NODE_ENV !== "production";
}

/** Encrypt a TOTP secret for storage; `null` if no key in production. */
export function sealTotpSecret(userId: string, secret: string): string | null {
	const sealed = encryptSecret(secret, totpAad(userId));
	if (sealed) {
		return sealed;
	}
	return process.env.NODE_ENV === "production" ? null : `${PLAINTEXT_SECRET_PREFIX}${secret}`;
}

/** Decrypt a stored TOTP secret (`null` if unreadable). */
export function openTotpSecret(userId: string, stored: string | null | undefined): string | null {
	if (!stored) {
		return null;
	}
	if (stored.startsWith(PLAINTEXT_SECRET_PREFIX)) {
		return stored.slice(PLAINTEXT_SECRET_PREFIX.length);
	}
	if (!isEncryptedSecret(stored)) {
		return null;
	}
	return decryptSecret(stored, totpAad(userId));
}

export { totpAad as adminTotpSecretAad };
