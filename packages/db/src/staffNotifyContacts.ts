import type { IntegrationSettingsValues } from "@store/shared";

import { User } from "./models/User";

interface StoreSettingsEmailSource {
	supportEmail: string;
}

/** Every active team email plus staff/support inboxes — staff must not miss alerts. */
export async function collectStaffEmailRecipients(integration: IntegrationSettingsValues, storeSettings: StoreSettingsEmailSource, extraEmail?: string): Promise<string[]> {
	const emails = new Set<string>();
	const primary = integration.staffNotifyEmail.trim() || storeSettings.supportEmail.trim();
	const support = storeSettings.supportEmail.trim();
	if (primary) {
		emails.add(primary);
	}
	if (support) {
		emails.add(support);
	}
	if (extraEmail?.trim()) {
		emails.add(extraEmail.trim());
	}

	const team = await User.find({ isActive: { $ne: false } })
		.select({ email: 1 })
		.lean<Array<{ email?: string }>>();
	for (const member of team) {
		const email = member.email?.trim();
		if (email) {
			emails.add(email);
		}
	}

	return [...emails];
}
