import type { Types } from "mongoose";
import type { CustomerAttributes, CustomerAddressAttributes, WithTimestamps } from "@store/db";
import { asArray, asNumber, asString, objectIdString, toIsoDate } from "@store/shared";
import type { AdminCustomer, AdminCustomerAddress } from "@/types/models";
import { toCustomerRisk } from "@/lib/orders/orderCustomerRisk";

export type CustomerLean = WithTimestamps<CustomerAttributes> & { _id: Types.ObjectId };

interface CustomerStats {
	orderCount: number;
	lifetimeSpendRupees: number;
	lastOrderAt?: Date;
	loyaltyBalance?: number;
	loyaltyLifetimeEarned?: number;
}

function toAddress(address: CustomerAddressAttributes): AdminCustomerAddress {
	return {
		id: objectIdString(address?._id),
		label: address?.label,
		recipientName: asString(address?.recipientName),
		phoneNumber: asString(address?.phoneNumber),
		city: asString(address?.city),
		area: address?.area,
		street: address?.street,
		postalCode: address?.postalCode,
		isDefault: address?.isDefault ?? false,
	};
}

/**
 * `rtoWarningThreshold` (store setting) adds the blocked / repeat-RTO `risk`
 * flags — pass it from detail endpoints; list rows leave it out.
 */
export function toCustomerResponse(customer: CustomerLean, stats: CustomerStats = { orderCount: 0, lifetimeSpendRupees: 0 }, rtoWarningThreshold?: number): AdminCustomer {
	return {
		id: objectIdString(customer?._id),
		name: asString(customer?.name, "Customer"),
		phoneNumber: asString(customer?.phoneNumber),
		city: asString(customer?.city),
		isLoyaltyMember: customer?.isLoyaltyMember ?? false,
		loyaltyBalance: asNumber(stats?.loyaltyBalance),
		loyaltyLifetimeEarned: asNumber(stats?.loyaltyLifetimeEarned),
		orderCount: asNumber(stats?.orderCount),
		lifetimeSpendRupees: asNumber(stats?.lifetimeSpendRupees),
		lastOrderAt: stats?.lastOrderAt ? toIsoDate(stats?.lastOrderAt) : undefined,
		notes: customer?.notes,
		addresses: asArray<CustomerAddressAttributes>(customer?.addresses).map(toAddress),
		createdAt: toIsoDate(customer?.createdAt),
		updatedAt: toIsoDate(customer?.updatedAt),
		...(customer?.anonymizedAt ? { anonymizedAt: toIsoDate(customer.anonymizedAt) } : {}),
		...(rtoWarningThreshold !== undefined
			? { risk: toCustomerRisk(customer, rtoWarningThreshold), blockedAt: customer?.blockedAt ? toIsoDate(customer.blockedAt) : undefined }
			: {}),
	};
}
