import { canSealTotpSecrets, connectDB, getAdminSecurityPolicy, getStoreSettings, handleMongoError, isTwoFactorRequiredFor, openTotpSecret, sealTotpSecret, User } from "@store/db";
import { badRequest, checkRateLimit, logger, ok, parseBody, tooManyRequests, verifyPassword } from "@store/shared";
import { buildOtpAuthUri, formatTotpSecretForDisplay, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, looksLikeRecoveryCode, verifyTotp } from "@store/shared/server";

import { requireSession } from "@/lib/api/requireSession";
import { invalidateSessionCache } from "@/lib/permissions";
import { recordAuthActivity } from "@/lib/services/activityLog";

/**
 * Admin TOTP two-factor management for the signed-in admin.
 *
 *   GET                                   → status
 *   POST { action: "setup" }              → new pending secret + otpauth URI (not active yet)
 *   POST { action: "enable", code, currentPassword }      → verify first code, activate, return 8 recovery codes (shown once)
 *   POST { action: "disable", code, currentPassword }     → turn off (blocked while the team policy requires it)
 *   POST { action: "regenerate", code, currentPassword }  → replace recovery codes
 *
 * Secrets are sealed with the settings encryption keyring (`enc:v2`,
 * rotatable); recovery codes are stored as SHA-256 hashes.
 */

const MANAGE_RATE_LIMIT_SCOPE = "admin:2fa-manage";
const MANAGE_RATE_LIMIT_MAX = 10;
const MANAGE_RATE_LIMIT_WINDOW_MS = 15 * 60_000;

type TwoFactorAction = "setup" | "enable" | "disable" | "regenerate";

interface TwoFactorBody {
	action?: unknown;
	code?: unknown;
	currentPassword?: unknown;
}

interface TwoFactorUserRecord {
	_id: unknown;
	email: string;
	name: string;
	role: Parameters<typeof isTwoFactorRequiredFor>[0]["role"];
	isSuperAdmin?: boolean;
	passwordHash?: string;
	twoFactorEnabled?: boolean;
	twoFactorEnabledAt?: Date;
	twoFactorSecret?: string;
	twoFactorPendingSecret?: string;
	twoFactorLastUsedStep?: number;
	twoFactorRecoveryCodeHashes?: string[];
}

async function loadRecord(userId: string): Promise<TwoFactorUserRecord | null> {
	await connectDB();
	return User.findById(userId)
		.select(
			"+passwordHash +twoFactorSecret +twoFactorPendingSecret +twoFactorLastUsedStep +twoFactorRecoveryCodeHashes email name role isSuperAdmin twoFactorEnabled twoFactorEnabledAt",
		)
		.lean<TwoFactorUserRecord>();
}

async function statusFor(record: TwoFactorUserRecord) {
	const policy = await getAdminSecurityPolicy();
	return {
		enabled: record.twoFactorEnabled === true,
		enabledAt: record.twoFactorEnabledAt?.toISOString() ?? null,
		recoveryCodesLeft: record.twoFactorRecoveryCodeHashes?.length ?? 0,
		required: isTwoFactorRequiredFor({ role: record.role, isSuperAdmin: record.isSuperAdmin }, policy),
		pendingSetup: Boolean(record.twoFactorPendingSecret),
		encryptionAvailable: canSealTotpSecrets(),
	};
}

async function passwordMatches(record: TwoFactorUserRecord, currentPassword: unknown): Promise<boolean> {
	return typeof currentPassword === "string" && currentPassword.length > 0 && Boolean(record.passwordHash) && (await verifyPassword(currentPassword, record.passwordHash!));
}

/** Verify a TOTP against `sealedSecret` (and optionally accept a recovery code). Returns the accepted TOTP step, `0` for a recovery code, or `null`. */
function verifyCode(userId: string, record: TwoFactorUserRecord, sealedSecret: string | undefined, code: unknown, allowRecovery: boolean): number | null {
	if (typeof code !== "string" || !code.trim()) {
		return null;
	}
	if (allowRecovery && looksLikeRecoveryCode(code)) {
		return (record.twoFactorRecoveryCodeHashes ?? []).includes(hashRecoveryCode(code)) ? 0 : null;
	}
	const secret = openTotpSecret(userId, sealedSecret);
	if (!secret) {
		return null;
	}
	return verifyTotp(secret, code, { lastUsedStep: record.twoFactorLastUsedStep ?? null });
}

export async function GET() {
	const { actor, response } = await requireSession(undefined, { allowPendingTwoFactor: true });
	if (response) {
		return response;
	}
	try {
		const record = await loadRecord(actor.id);
		if (!record) {
			return badRequest("Account not found.");
		}
		return ok(await statusFor(record));
	} catch (error) {
		return handleMongoError(error);
	}
}

export async function POST(request: Request) {
	const { actor, response } = await requireSession(undefined, { allowPendingTwoFactor: true });
	if (response) {
		return response;
	}
	const body = await parseBody<TwoFactorBody>(request);
	if (body instanceof Response) {
		return body;
	}
	const action = body.action as TwoFactorAction;
	if (!["setup", "enable", "disable", "regenerate"].includes(action)) {
		return badRequest("Unknown action.");
	}

	const limit = await checkRateLimit({ scope: MANAGE_RATE_LIMIT_SCOPE, key: actor.id, max: MANAGE_RATE_LIMIT_MAX, windowMs: MANAGE_RATE_LIMIT_WINDOW_MS });
	if (!limit.isAllowed) {
		return tooManyRequests(limit.retryAfterMs);
	}

	try {
		const record = await loadRecord(actor.id);
		if (!record) {
			return badRequest("Account not found.");
		}
		const auditUser = { id: actor.id, name: record.name, role: record.role, isSuperAdmin: record.isSuperAdmin };

		if (action === "setup") {
			if (record.twoFactorEnabled) {
				return badRequest("Two-factor sign-in is already on. Turn it off first to re-enrol.");
			}
			const secret = generateTotpSecret();
			const sealed = sealTotpSecret(actor.id, secret);
			if (!sealed) {
				return badRequest("Two-factor sign-in needs SETTINGS_ENCRYPTION_KEY configured on the server.");
			}
			await User.updateOne({ _id: actor.id }, { $set: { twoFactorPendingSecret: sealed } });
			const settings = await getStoreSettings();
			const issuer = `${settings.siteName?.trim() || "Store"} Admin`;
			return ok({ secret, formattedSecret: formatTotpSecretForDisplay(secret), otpauthUri: buildOtpAuthUri({ issuer, accountName: record.email, secret }), issuer });
		}

		if (!(await passwordMatches(record, body.currentPassword))) {
			return badRequest("Your current password is incorrect.");
		}

		if (action === "enable") {
			if (record.twoFactorEnabled) {
				return badRequest("Two-factor sign-in is already on.");
			}
			if (!record.twoFactorPendingSecret) {
				return badRequest("Start setup first.");
			}
			const step = verifyCode(actor.id, record, record.twoFactorPendingSecret, body.code, false);
			if (step === null) {
				return badRequest("That code didn't match. Check the time on your phone and try the newest code.");
			}
			const recoveryCodes = generateRecoveryCodes();
			await User.updateOne(
				{ _id: actor.id },
				{
					$set: {
						twoFactorEnabled: true,
						twoFactorEnabledAt: new Date(),
						twoFactorSecret: record.twoFactorPendingSecret,
						twoFactorLastUsedStep: step,
						twoFactorRecoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
					},
					$unset: { twoFactorPendingSecret: "" },
				},
			);
			invalidateSessionCache(actor.id);
			await recordAuthActivity({ user: auditUser, action: "two_factor_enabled", detail: "Authenticator app enrolled; 8 recovery codes issued" });
			return ok({ enabled: true, recoveryCodes });
		}

		if (!record.twoFactorEnabled) {
			return badRequest("Two-factor sign-in is not on.");
		}
		const step = verifyCode(actor.id, record, record.twoFactorSecret, body.code, action === "disable");
		if (step === null) {
			return badRequest("That code didn't match.");
		}

		if (action === "disable") {
			const policy = await getAdminSecurityPolicy();
			if (isTwoFactorRequiredFor({ role: record.role, isSuperAdmin: record.isSuperAdmin }, policy)) {
				return badRequest("Your role is required to use two-factor sign-in, so it can't be turned off.");
			}
			await User.updateOne(
				{ _id: actor.id },
				{
					$set: { twoFactorEnabled: false },
					$unset: { twoFactorSecret: "", twoFactorPendingSecret: "", twoFactorLastUsedStep: "", twoFactorRecoveryCodeHashes: "", twoFactorEnabledAt: "" },
				},
			);
			invalidateSessionCache(actor.id);
			await recordAuthActivity({ user: auditUser, action: "two_factor_disabled", detail: "Turned off by the account owner" });
			return ok({ enabled: false });
		}

		const recoveryCodes = generateRecoveryCodes();
		await User.updateOne({ _id: actor.id }, { $set: { twoFactorRecoveryCodeHashes: recoveryCodes.map(hashRecoveryCode), ...(step > 0 ? { twoFactorLastUsedStep: step } : {}) } });
		await recordAuthActivity({ user: auditUser, action: "recovery_codes_regenerated", detail: "Previous recovery codes revoked" });
		return ok({ enabled: true, recoveryCodes });
	} catch (error) {
		logger.error({ error, userId: actor.id }, "Two-factor management failed");
		return handleMongoError(error);
	}
}
