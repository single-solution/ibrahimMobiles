import { badRequest, FIELD_LIMITS, hashPassword, isValidationError, ok, parseBody, validateEmail, validateNewPassword, validateString, verifyPassword } from "@store/shared";
import { connectDB, handleMongoError, User } from "@store/db";

import { requireSession } from "@/lib/api/requireSession";
import { invalidateSessionCache } from "@/lib/permissions";
import { recordAuthActivity } from "@/lib/services/activityLog";
import { toUserResponse, type UserLean } from "@/lib/serializers/user";

export async function GET() {
	const { actor, response } = await requireSession(undefined, { allowPendingTwoFactor: true });
	if (response) {
		return response;
	}

	try {
		await connectDB();
		const doc = await User.findById(actor.id).lean<UserLean>();
		if (!doc) {
			return badRequest("Account not found.");
		}

		return ok(toUserResponse(doc));
	} catch (error) {
		return handleMongoError(error);
	}
}

interface AccountUpdateInput {
	name?: unknown;
	email?: unknown;
	phoneNumber?: unknown;
	password?: unknown;
	/** Required to change the email or password (re-authentication). */
	currentPassword?: unknown;
}

export async function PUT(request: Request) {
	const { actor, response } = await requireSession(undefined, { allowPendingTwoFactor: true });
	if (response) {
		return response;
	}

	const body = await parseBody<AccountUpdateInput>(request);
	if (body instanceof Response) {
		return body;
	}

	const update: Record<string, unknown> = {};

	if (body.name !== undefined) {
		const result = validateString(body.name, {
			label: "Name",
			max: FIELD_LIMITS.shortText,
		});
		if (isValidationError(result)) {
			return badRequest(result.error);
		}
		update.name = result;
	}
	if (body.email !== undefined) {
		const result = validateEmail(body.email);
		if (isValidationError(result)) {
			return badRequest(result.error);
		}
		update.email = result;
	}
	if (body.phoneNumber !== undefined) {
		update.phoneNumber = typeof body.phoneNumber === "string" && body.phoneNumber.trim().length > 0 ? body.phoneNumber.trim().slice(0, FIELD_LIMITS.phoneNumber) : undefined;
	}
	if (body.password !== undefined) {
		const result = validateNewPassword(body.password, { userInputs: [actor.email, actor.name, typeof update.email === "string" ? update.email : undefined] });
		if (isValidationError(result)) {
			return badRequest(result.error);
		}
		update.passwordHash = await hashPassword(result);
		update.passwordChangedAt = new Date();
	}

	await connectDB();
	const emailChanged = typeof update.email === "string" && update.email !== actor.email.toLowerCase();
	if (!emailChanged) {
		delete update.email;
	}
	const passwordChanged = update.passwordHash !== undefined;
	// Re-authenticate before changing sign-in credentials so a hijacked
	// session can't take the account over.
	if (emailChanged || passwordChanged) {
		const current = await User.findById(actor.id).select("+passwordHash").lean<{ passwordHash?: string }>();
		const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
		if (!current?.passwordHash || !currentPassword || !(await verifyPassword(currentPassword, current.passwordHash))) {
			return badRequest("Enter your current password to change your email or password.");
		}
	}

	if (Object.keys(update).length === 0) {
		return badRequest("No fields to update.");
	}

	try {
		const doc = await User.findByIdAndUpdate(actor.id, { $set: update }, { new: true, runValidators: true }).lean<UserLean>();
		if (!doc) {
			return badRequest("Account not found.");
		}

		invalidateSessionCache(actor.id);
		const auditUser = { id: actor.id, name: doc.name, role: actor.role, isSuperAdmin: actor.isSuperAdmin };
		if (emailChanged) {
			await recordAuthActivity({ user: auditUser, action: "email_changed", detail: "Changed own sign-in email" });
		}
		if (passwordChanged) {
			await recordAuthActivity({ user: auditUser, action: "password_changed", detail: "Changed own password" });
		}
		return ok(toUserResponse(doc));
	} catch (error) {
		return handleMongoError(error);
	}
}
