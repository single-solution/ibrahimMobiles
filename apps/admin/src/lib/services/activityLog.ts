import { ActivityEntry, type ActivityAction, type ActivityResourceType } from "@store/db";
import type { VerifiedUser } from "@/lib/permissions";
import { logger } from "@store/shared";

interface RecordActivityInput {
	actor: VerifiedUser;
	action: ActivityAction;
	resourceType: ActivityResourceType;
	resourceId?: string;
	resourceLabel: string;
	detail?: string;
}

/**
 * Append a single audit-log entry. Failures are logged but never thrown — an
 * activity-log write should not break a successful business operation.
 */
export async function recordActivity(input: RecordActivityInput): Promise<void> {
	try {
		await ActivityEntry.create({
			actorUserId: input.actor.id,
			actorName: input.actor.name,
			actorRole: input.actor.isSuperAdmin ? "owner" : input.actor.role,
			action: input.action,
			resourceType: input.resourceType,
			resourceId: input.resourceId,
			resourceLabel: input.resourceLabel,
			detail: input.detail,
		});
	} catch (error) {
		logger.error({ error, input }, "Failed to write activity log entry");
	}
}

interface RecordAuthActivityInput {
	/** Known account (success, password change, …); omit for failed sign-ins on unknown emails. */
	user?: { id: string; name: string; role: string; isSuperAdmin?: boolean } | null;
	/** Label when there is no user — pass a *masked* email, never the raw one. */
	fallbackLabel?: string;
	action: ActivityAction;
	detail?: string;
}

/**
 * Security audit entry for auth events that happen outside a verified session
 * (sign-in success / failure, password reset). Never throws. Entries only go
 * to the admin audit log — nothing here is shown on the login page, so the UI
 * never reveals whether an email exists.
 */
export async function recordAuthActivity(input: RecordAuthActivityInput): Promise<void> {
	try {
		await ActivityEntry.create({
			actorUserId: input.user?.id,
			actorName: input.user?.name ?? input.fallbackLabel ?? "Unknown",
			actorRole: input.user ? (input.user.isSuperAdmin ? "owner" : input.user.role) : "anonymous",
			action: input.action,
			resourceType: "auth",
			resourceId: input.user?.id,
			resourceLabel: input.user?.name ?? input.fallbackLabel ?? "Unknown account",
			detail: input.detail,
		});
	} catch (error) {
		logger.error({ error, action: input.action }, "Failed to write auth activity entry");
	}
}
