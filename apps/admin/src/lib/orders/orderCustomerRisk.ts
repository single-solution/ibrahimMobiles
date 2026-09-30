import type { Types } from "mongoose";

import { Customer, getStoreSettings } from "@store/db";
import { isRtoFlagged } from "@store/shared";

import type { AdminCustomerRisk } from "@/types/models";

/**
 * COD-safety signals for the customer behind an order (blocked, repeat
 * return-to-origin). Shown as badges on the admin order + customer screens.
 * Best-effort: a lookup failure returns "no flags" rather than failing the page.
 */
export async function loadOrderCustomerRisk(customerId: Types.ObjectId | string | undefined): Promise<AdminCustomerRisk> {
	const empty: AdminCustomerRisk = { isBlocked: false, returnToOriginCount: 0, isRtoFlagged: false };
	if (!customerId) {
		return empty;
	}
	try {
		const [customer, settings] = await Promise.all([
			Customer.findById(customerId)
				.select({ isBlocked: 1, blockedReason: 1, returnToOriginCount: 1 })
				.lean<{ isBlocked?: boolean; blockedReason?: string; returnToOriginCount?: number }>(),
			getStoreSettings(),
		]);
		if (!customer) {
			return empty;
		}
		return toCustomerRisk(customer, settings.rtoWarningThreshold);
	} catch {
		return empty;
	}
}

export function toCustomerRisk(customer: { isBlocked?: boolean; blockedReason?: string; returnToOriginCount?: number }, rtoWarningThreshold: number): AdminCustomerRisk {
	const returnToOriginCount = Math.max(0, Math.floor(customer.returnToOriginCount ?? 0));
	return {
		isBlocked: customer.isBlocked === true,
		blockedReason: customer.isBlocked ? customer.blockedReason : undefined,
		returnToOriginCount,
		isRtoFlagged: isRtoFlagged(returnToOriginCount, rtoWarningThreshold),
	};
}
