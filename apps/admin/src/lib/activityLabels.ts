import type { AdminActivityResourceType } from "@/types/models";

/** Human-readable labels for {@link AdminActivityEntry} `action` values. */
export const ACTIVITY_ACTION_LABEL: Record<string, string> = {
	created: "Created",
	updated: "Updated",
	deleted: "Deleted",
	archived: "Archived",
	restored: "Restored",
	status_changed: "Status changed",
	login: "Signed in",
	logout: "Signed out",
	invited: "Invited",
	signin_code_issued: "Sign-in code issued",
	payment_recorded: "Payment recorded",
	refund_recorded: "Refund recorded",
	blocked: "Blocked",
	unblocked: "Unblocked",
	login_failed: "Sign-in failed",
	email_changed: "Email changed",
	password_changed: "Password changed",
	password_reset_requested: "Password reset requested",
	password_reset_completed: "Password reset",
	two_factor_enabled: "Two-factor enabled",
	two_factor_disabled: "Two-factor disabled",
	recovery_codes_regenerated: "Recovery codes regenerated",
	uploaded: "Uploaded",
	exported: "Exported",
	imported: "Imported",
};

export function formatActivityAction(action: string): string {
	return ACTIVITY_ACTION_LABEL[action] ?? action.replace(/_/g, " ");
}

export function resolveResourceUrl(type: AdminActivityResourceType, id?: string): string | null {
	if (!id) return null;
	switch (type) {
		case "order":
			return `/orders?order=${id}`;
		case "customer":
			return `/customers?customer=${id}`;
		case "product":
			return `/products?product=${id}`;
		case "team":
			return `/team?member=${id}`;
		case "inquiry":
			return `/inquiries?inquiry=${id}`;
		case "loyalty":
			return `/settings?tab=loyalty`;
		case "settings":
			return `/settings?tab=${id}`;
		case "offer":
			return `/offers`;
		case "return_request":
			return `/returns?request=${id}`;
		case "brand":
		case "category":
		case "grade":
		case "attribute":
			return `/categories`;
		default:
			return null;
	}
}
