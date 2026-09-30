import { forbidden } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { hasPermission, type VerifiedUser } from "@/lib/permissions";
import type { PermissionKey } from "@/lib/permissionsCatalog";
import { recordActivity } from "@/lib/services/activityLog";

/**
 * Gate for CSV exports: the resource's view permission AND `data_export`
 * (bulk PII leaves the admin). Returns the actor or a response to return.
 */
export async function requireExportSession(viewPermission: PermissionKey): Promise<{ actor: VerifiedUser; response: null } | { actor: null; response: Response }> {
	const { actor, response } = await requireSession(viewPermission);
	if (response) {
		return { actor: null, response };
	}
	if (!hasPermission(actor, "data_export")) {
		return { actor: null, response: forbidden("You do not have permission to export data.") };
	}
	return { actor, response: null };
}

/** Audit every export (who pulled which dataset with which filters). */
export function recordExport(actor: VerifiedUser, resourceType: "order" | "customer" | "product", label: string, detail?: string): void {
	void recordActivity({ actor, action: "exported", resourceType, resourceId: "export", resourceLabel: label, detail });
}
