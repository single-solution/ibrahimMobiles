import type { Types } from "mongoose";

import type { IntegrationSettingsValues } from "@store/shared";

import { User } from "./models/User";
import { collectStaffEmailRecipients } from "./staffNotifyContacts";

interface StoreSettingsEmailSource {
	supportEmail: string;
}

interface InquiryAssigneeSource {
	assignedToUserId?: Types.ObjectId | null;
}

export interface InquiryStaffNotifyTargets {
	notifyEmails: string[];
}

/**
 * Staff alert routing for inquiries: all team emails plus the assignee email when set.
 */
export async function resolveInquiryStaffNotifyTargets(
	inquiry: InquiryAssigneeSource,
	integration: IntegrationSettingsValues,
	storeSettings: StoreSettingsEmailSource,
): Promise<InquiryStaffNotifyTargets> {
	let assigneeEmail = "";

	if (inquiry.assignedToUserId) {
		const assignee = await User.findById(inquiry.assignedToUserId).select({ email: 1, isActive: 1 }).lean<{ email?: string; isActive?: boolean }>();
		if (assignee?.isActive) {
			assigneeEmail = assignee.email?.trim() ?? "";
		}
	}

	const emails = new Set(await collectStaffEmailRecipients(integration, storeSettings, assigneeEmail));

	return {
		notifyEmails: [...emails],
	};
}
