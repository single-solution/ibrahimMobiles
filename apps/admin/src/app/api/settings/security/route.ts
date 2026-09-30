import { getAdminSecurityPolicy, handleMongoError, setRequire2faForRoles, USER_ROLES } from "@store/db";
import { badRequest, forbidden, ok, parseBody } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import type { VerifiedUser } from "@/lib/permissions";
import { recordActivity } from "@/lib/services/activityLog";

/**
 * Team sign-in security policy — which roles must use two-factor sign-in.
 * Owners and super-admins only. Admins in a required role who haven't
 * enrolled are sent to /account to set it up before anything else works.
 */

function canManageSecurity(actor: VerifiedUser): boolean {
	return actor.isSuperAdmin || actor.role === "owner";
}

export async function GET() {
	const { actor, response } = await requireSession(undefined, { allowPendingTwoFactor: true });
	if (response) {
		return response;
	}
	try {
		const policy = await getAdminSecurityPolicy();
		return ok({ ...policy, roles: USER_ROLES, canManage: canManageSecurity(actor) });
	} catch (error) {
		return handleMongoError(error);
	}
}

export async function PUT(request: Request) {
	const { actor, response } = await requireSession();
	if (response) {
		return response;
	}
	if (!canManageSecurity(actor)) {
		return forbidden("Only owners can change the team security policy.");
	}
	const body = await parseBody<{ require2faForRoles?: unknown }>(request);
	if (body instanceof Response) {
		return body;
	}
	if (!Array.isArray(body.require2faForRoles)) {
		return badRequest("require2faForRoles must be a list of roles.");
	}
	try {
		const policy = await setRequire2faForRoles(body.require2faForRoles, actor.id);
		void recordActivity({
			actor,
			action: "updated",
			resourceType: "settings",
			resourceId: "security",
			resourceLabel: "Team sign-in security",
			detail: `Two-factor required for: ${policy.require2faForRoles.join(", ") || "no roles"}`,
		});
		return ok({ ...policy, roles: USER_ROLES, canManage: true });
	} catch (error) {
		return handleMongoError(error);
	}
}
