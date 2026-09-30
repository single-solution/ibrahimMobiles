/**
 * Customer data rights (A24): anonymization and orphan cleanup.
 *
 * Anonymize keeps what accounting needs (orders with totals, items and
 * statuses; the loyalty ledger's numbers) and scrubs everything that
 * identifies the person: name, phone, city, addresses, notes, wishlist on
 * the Customer; the customer snapshot + delivery address on every order;
 * chat threads (deleted with their messages), stock alerts (deleted), and
 * review text (replaced with `[removed]`, rating kept, hidden from the PDP).
 */

import { Types } from "mongoose";

import { REVIEW_REMOVED_TEXT } from "@store/shared";

import { Customer } from "./models/Customer";
import { Inquiry } from "./models/Inquiry";
import { InquiryMessage } from "./models/InquiryMessage";
import { LoyaltyAccount } from "./models/LoyaltyAccount";
import { Order } from "./models/Order";
import { Review } from "./models/Review";
import { StockAlert } from "./models/StockAlert";
import { recomputeProductRating } from "./reviews";

export const ANONYMIZED_CUSTOMER_NAME = "Anonymized customer";
const ANONYMIZED_PLACEHOLDER = "—";

/** Unique, non-dialable phone placeholder (keeps any unique phone index satisfied). */
export function anonymizedPhonePlaceholder(customerId: string): string {
	return `anon-${customerId}`;
}

export interface AnonymizeCustomerResult {
	ordersScrubbed: number;
	inquiriesDeleted: number;
	stockAlertsDeleted: number;
	reviewsScrubbed: number;
}

async function deleteInquiriesFor(customerId: Types.ObjectId, phoneNumber: string | undefined): Promise<number> {
	const match: Record<string, unknown>[] = [{ customerId }];
	if (phoneNumber && !phoneNumber.startsWith("anon")) match.push({ phoneNumber });
	const inquiries = await Inquiry.find({ $or: match }).select({ _id: 1 }).lean<Array<{ _id: Types.ObjectId }>>();
	if (inquiries.length === 0) return 0;
	const ids = inquiries.map((row) => row._id);
	await InquiryMessage.deleteMany({ inquiryId: { $in: ids } });
	const result = await Inquiry.deleteMany({ _id: { $in: ids } });
	return result.deletedCount ?? 0;
}

/** Irreversibly scrub a customer's personal data. Returns `null` when the customer does not exist. */
export async function anonymizeCustomer(customerIdInput: string): Promise<AnonymizeCustomerResult | null> {
	const customerId = new Types.ObjectId(customerIdInput);
	const customer = await Customer.findById(customerId).select({ phoneNumber: 1 }).lean<{ phoneNumber?: string }>();
	if (!customer) return null;

	const [orders, inquiriesDeleted, alerts, reviewedProducts] = await Promise.all([
		Order.updateMany(
			{ customerId },
			{
				$set: {
					"customerSnapshot.name": ANONYMIZED_CUSTOMER_NAME,
					"customerSnapshot.phoneNumber": ANONYMIZED_PLACEHOLDER,
					"customerSnapshot.city": ANONYMIZED_PLACEHOLDER,
				},
			},
		),
		deleteInquiriesFor(customerId, customer.phoneNumber),
		StockAlert.deleteMany({ $or: [{ customerId }, ...(customer.phoneNumber ? [{ phone: customer.phoneNumber }] : [])] }),
		Review.distinct("productId", { customerId }),
	]);

	// Delivery addresses: keep the (required) shape so order screens still render.
	await Order.updateMany(
		{ customerId, address: { $exists: true } },
		{
			$set: { "address.recipientName": ANONYMIZED_CUSTOMER_NAME, "address.phoneNumber": ANONYMIZED_PLACEHOLDER, "address.city": ANONYMIZED_PLACEHOLDER },
			$unset: { "address.street": "", "address.area": "", "address.postalCode": "", paymentProof: "" },
		},
	);

	const reviews = await Review.updateMany(
		{ customerId },
		{ $set: { title: "", body: REVIEW_REMOVED_TEXT, reviewerName: ANONYMIZED_CUSTOMER_NAME, status: "rejected" }, $unset: { reply: "" } },
	);
	await Promise.all((reviewedProducts as Types.ObjectId[]).map((productId) => recomputeProductRating(productId)));

	await Customer.updateOne(
		{ _id: customerId },
		{
			$set: {
				name: ANONYMIZED_CUSTOMER_NAME,
				phoneNumber: anonymizedPhonePlaceholder(customerIdInput),
				city: ANONYMIZED_PLACEHOLDER,
				addresses: [],
				isLoyaltyMember: false,
				anonymizedAt: new Date(),
			},
			$unset: { notes: "", wishlist: "", userId: "" },
		},
	);

	return {
		ordersScrubbed: orders.modifiedCount ?? 0,
		inquiriesDeleted,
		stockAlertsDeleted: alerts.deletedCount ?? 0,
		reviewsScrubbed: reviews.modifiedCount ?? 0,
	};
}

/**
 * Remove the rows that point at a customer being hard-deleted (only allowed
 * with no orders): loyalty account, chat threads + messages, stock alerts,
 * reviews. Call after `Customer.findByIdAndDelete`.
 */
export async function deleteCustomerOrphans(customerIdInput: string, phoneNumber?: string): Promise<void> {
	const customerId = new Types.ObjectId(customerIdInput);
	const reviewedProducts = (await Review.distinct("productId", { customerId })) as Types.ObjectId[];
	await Promise.all([
		LoyaltyAccount.deleteMany({ customerId }),
		deleteInquiriesFor(customerId, phoneNumber),
		StockAlert.deleteMany({ $or: [{ customerId }, ...(phoneNumber ? [{ phone: phoneNumber }] : [])] }),
		Review.deleteMany({ customerId }),
	]);
	await Promise.all(reviewedProducts.map((productId) => recomputeProductRating(productId)));
}
