import type { ReturnRequestStatus } from "@store/shared";

import type { StatusTone } from "@/components/shared/StatusPill";

export const RETURN_STATUS_TONE: Record<ReturnRequestStatus, StatusTone> = {
	requested: "warn",
	approved: "info",
	received: "accent",
	rejected: "danger",
	refunded: "success",
	replaced: "success",
	repaired: "success",
	closed: "neutral",
};

/** Button label for moving a claim to `status`. */
export const RETURN_ACTION_LABELS: Record<ReturnRequestStatus, string> = {
	requested: "Reopen",
	approved: "Approve",
	rejected: "Reject",
	received: "Mark received",
	refunded: "Refund",
	replaced: "Mark replaced",
	repaired: "Mark repaired",
	closed: "Close",
};
