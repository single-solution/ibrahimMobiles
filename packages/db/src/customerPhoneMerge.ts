import mongoose, { type Model, type Types } from "mongoose";

import { normalizePhoneNumber } from "@store/shared";

import { connectDB } from "./connection";
import { mergeInquiryMessagesInto } from "./inquiryMessages";
import { isMongoDuplicateKeyErrorOn } from "./mongoErrors";
import { Customer, type CustomerAttributes } from "./models/Customer";
import { Inquiry } from "./models/Inquiry";
import { LoyaltyAccount, type LoyaltyAccountAttributes } from "./models/LoyaltyAccount";

/**
 * `Customer.phoneNumber` identity: race-safe upsert (unique index + E11000
 * re-read) and the duplicate-merge used by `scripts/migrate-customer-phones.mjs`
 * before the unique index is built.
 */

/* ------------------------------------------------------------------------ */
/* Race-safe upsert                                                          */
/* ------------------------------------------------------------------------ */

/**
 * Find-or-create a customer by canonical phone. With the unique index a
 * concurrent insert loses with E11000 — re-read the winner instead of failing.
 */
export async function upsertCustomerByPhone(phoneNumber: string, insertFields: Partial<CustomerAttributes>): Promise<mongoose.HydratedDocument<CustomerAttributes>> {
	const filter = { phoneNumber };
	try {
		const doc = await Customer.findOneAndUpdate(filter, { $setOnInsert: { ...insertFields, phoneNumber } }, { returnDocument: "after", upsert: true });
		if (doc) {
			return doc;
		}
	} catch (error) {
		if (!isMongoDuplicateKeyErrorOn(error, "phoneNumber")) {
			throw error;
		}
	}
	const existing = await Customer.findOne(filter);
	if (!existing) {
		throw new Error("Customer upsert lost a duplicate-key race but the winner could not be read");
	}
	return existing;
}

/* ------------------------------------------------------------------------ */
/* Merge planning (pure)                                                     */
/* ------------------------------------------------------------------------ */

export interface CustomerPhoneRow {
	_id: Types.ObjectId | string;
	phoneNumber: string;
	createdAt?: Date | string | null;
}

export interface CustomerMergeGroup {
	canonicalPhone: string;
	keepId: string;
	mergeIds: string[];
	/** The kept record's stored phone differs from the canonical form. */
	normalizeKeptPhone: boolean;
}

export interface CustomerPhoneMergePlan {
	groups: CustomerMergeGroup[];
	/** Rows whose phone cannot be normalised (left untouched; unique on the raw value). */
	unparseable: string[];
}

function timeOf(value: CustomerPhoneRow["createdAt"]): number {
	if (!value) {
		return Number.POSITIVE_INFINITY;
	}
	const time = new Date(value).getTime();
	return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

/**
 * Group customers by canonical phone; keep the oldest (createdAt, then _id)
 * and merge the rest into it. Single rows whose stored phone is not canonical
 * are planned as a no-merge normalisation.
 */
export function planCustomerPhoneMerges(rows: readonly CustomerPhoneRow[]): CustomerPhoneMergePlan {
	const byPhone = new Map<string, CustomerPhoneRow[]>();
	const unparseable: string[] = [];
	for (const row of rows) {
		const canonical = normalizePhoneNumber(row.phoneNumber);
		if (!canonical) {
			// Anonymised placeholders (`anon-<id>`) and legacy junk are already unique per row.
			unparseable.push(String(row._id));
			continue;
		}
		const list = byPhone.get(canonical) ?? [];
		list.push(row);
		byPhone.set(canonical, list);
	}

	const groups: CustomerMergeGroup[] = [];
	for (const [canonicalPhone, list] of byPhone) {
		const sorted = [...list].sort((a, b) => timeOf(a.createdAt) - timeOf(b.createdAt) || String(a._id).localeCompare(String(b._id)));
		const [keep, ...rest] = sorted;
		if (!keep) {
			continue;
		}
		const normalizeKeptPhone = keep.phoneNumber !== canonicalPhone;
		if (rest.length === 0 && !normalizeKeptPhone) {
			continue;
		}
		groups.push({ canonicalPhone, keepId: String(keep._id), mergeIds: rest.map((row) => String(row._id)), normalizeKeptPhone });
	}
	groups.sort((a, b) => a.canonicalPhone.localeCompare(b.canonicalPhone));
	return { groups, unparseable };
}

type LoyaltyTransaction = LoyaltyAccountAttributes["transactions"][number];

/** Combine loyalty accounts: sums of balances, concatenated history (oldest first). */
export function mergeLoyaltyTotals(accounts: ReadonlyArray<Pick<LoyaltyAccountAttributes, "balance" | "lifetimeEarned" | "pendingFromShipping" | "transactions">>): {
	balance: number;
	lifetimeEarned: number;
	pendingFromShipping: number;
	transactions: LoyaltyTransaction[];
} {
	const transactions = accounts.flatMap((account) => account.transactions ?? []);
	transactions.sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());
	return {
		balance: accounts.reduce((sum, account) => sum + (account.balance ?? 0), 0),
		lifetimeEarned: accounts.reduce((sum, account) => sum + (account.lifetimeEarned ?? 0), 0),
		pendingFromShipping: accounts.reduce((sum, account) => sum + (account.pendingFromShipping ?? 0), 0),
		transactions,
	};
}

const INQUIRY_PREVIEW_MAX_LENGTH = 280;

/** Placeholder names given by OTP auto-signup ("Customer 1234"). */
const PLACEHOLDER_NAME = /^Customer \d{2,6}$/;

type MergeableCustomer = Pick<CustomerAttributes, "name" | "city" | "addresses" | "notes" | "isLoyaltyMember" | "seenByAdminIds"> & Record<string, unknown>;

/** Field-level merge of duplicate customers into the kept one (pure). */
export function mergeCustomerFields(keep: MergeableCustomer, duplicates: readonly MergeableCustomer[]): Record<string, unknown> {
	const update: Record<string, unknown> = {};
	const realName = [keep, ...duplicates].map((customer) => customer.name).find((name) => name && !PLACEHOLDER_NAME.test(name));
	if (realName && realName !== keep.name) {
		update.name = realName;
	}
	const realCity = [keep, ...duplicates].map((customer) => customer.city).find((city) => city && city !== "—");
	if (realCity && realCity !== keep.city) {
		update.city = realCity;
	}

	const addressKey = (address: CustomerAttributes["addresses"][number]) =>
		[address.recipientName, address.phoneNumber, address.city, address.area, address.street].map((part) => (part ?? "").trim().toLowerCase()).join("|");
	const addresses = [...(keep.addresses ?? [])];
	const seen = new Set(addresses.map(addressKey));
	const hasDefault = addresses.some((address) => address.isDefault);
	for (const duplicate of duplicates) {
		for (const address of duplicate.addresses ?? []) {
			const key = addressKey(address);
			if (!seen.has(key)) {
				seen.add(key);
				addresses.push({ ...address, isDefault: hasDefault ? false : address.isDefault });
			}
		}
	}
	if (addresses.length !== (keep.addresses ?? []).length) {
		update.addresses = addresses;
	}

	const notes = [keep.notes, ...duplicates.map((customer) => customer.notes)].filter((note): note is string => typeof note === "string" && note.trim().length > 0);
	const mergedNotes = [...new Set(notes)].join("\n\n");
	if (mergedNotes && mergedNotes !== (keep.notes ?? "")) {
		update.notes = mergedNotes.slice(0, 2_000);
	}
	if (!keep.isLoyaltyMember && duplicates.some((customer) => customer.isLoyaltyMember)) {
		update.isLoyaltyMember = true;
	}
	return update;
}

/* ------------------------------------------------------------------------ */
/* Apply                                                                     */
/* ------------------------------------------------------------------------ */

export interface ApplyCustomerMergeReport {
	keepId: string;
	mergedIds: string[];
	repointed: Record<string, number>;
	loyaltyMerged: boolean;
	inquiriesMerged: number;
}

/** Models (dynamic — includes ones added later) that reference a customer by `customerId`, except those merged specially. */
function customerReferencingModels(): Model<unknown>[] {
	const special = new Set(["LoyaltyAccount", "Inquiry", "Customer"]);
	return Object.values(mongoose.models).filter((model) => !special.has(model.modelName) && model.schema.path("customerId") !== undefined) as Model<unknown>[];
}

/** Array-valued fields that are unioned on merge when present on the schema. */
const UNION_ARRAY_FIELDS = ["seenByAdminIds", "wishlist"] as const;
/** Boolean flags where "any duplicate true" wins. */
const OR_FLAGS = ["isBlocked"] as const;
/** Numeric counters summed on merge. */
const SUM_COUNTERS = ["returnToOriginCount"] as const;

/**
 * Merge `group.mergeIds` into `group.keepId`: re-point every `customerId`
 * reference, fold loyalty accounts and chat threads, merge profile fields,
 * delete the duplicates, then set the canonical phone. Idempotent — safe to
 * re-run after a partial failure.
 */
export async function applyCustomerMerge(group: CustomerMergeGroup): Promise<ApplyCustomerMergeReport> {
	await connectDB();
	const keepId = new mongoose.Types.ObjectId(group.keepId);
	const mergeIds = group.mergeIds.map((id) => new mongoose.Types.ObjectId(id));
	const report: ApplyCustomerMergeReport = { keepId: group.keepId, mergedIds: group.mergeIds, repointed: {}, loyaltyMerged: false, inquiriesMerged: 0 };

	if (mergeIds.length > 0) {
		const [keep, duplicates] = await Promise.all([
			Customer.findById(keepId).lean<MergeableCustomer & { _id: Types.ObjectId }>(),
			Customer.find({ _id: { $in: mergeIds } }).lean<Array<MergeableCustomer & { _id: Types.ObjectId }>>(),
		]);
		if (!keep) {
			throw new Error(`Kept customer ${group.keepId} not found`);
		}

		// 1. Generic `customerId` references (orders, reviews, returns, stock alerts, …).
		for (const model of customerReferencingModels()) {
			const result = await model.updateMany({ customerId: { $in: mergeIds } } as never, { $set: { customerId: keepId } } as never);
			if (result.modifiedCount > 0) {
				report.repointed[model.modelName] = result.modifiedCount;
			}
		}

		// 2. Loyalty: one account per customer (unique) — fold balances + history.
		const accounts = await LoyaltyAccount.find({ customerId: { $in: [keepId, ...mergeIds] } }).lean<Array<LoyaltyAccountAttributes & { _id: Types.ObjectId }>>();
		const duplicateAccounts = accounts.filter((account) => !account.customerId.equals(keepId));
		if (duplicateAccounts.length > 0) {
			const totals = mergeLoyaltyTotals(accounts);
			const kept = accounts.find((account) => account.customerId.equals(keepId));
			if (kept) {
				await LoyaltyAccount.updateOne({ _id: kept._id }, { $set: totals });
				await LoyaltyAccount.deleteMany({ _id: { $in: duplicateAccounts.map((account) => account._id) } });
			} else {
				const [first, ...others] = duplicateAccounts;
				await LoyaltyAccount.updateOne({ _id: first!._id }, { $set: { ...totals, customerId: keepId } });
				if (others.length > 0) {
					await LoyaltyAccount.deleteMany({ _id: { $in: others.map((account) => account._id) } });
				}
			}
			report.loyaltyMerged = true;
		}

		// 3. Chat: one thread per signed-in customer (unique partial) — fold messages.
		const threads = await Inquiry.find({ customerId: { $in: [keepId, ...mergeIds] } })
			.select({ _id: 1, customerId: 1, messagesMigratedAt: 1, unreadByTeam: 1, unreadByCustomer: 1, lastMessageAt: 1 })
			.lean<Array<{ _id: Types.ObjectId; customerId: Types.ObjectId; unreadByTeam?: number; unreadByCustomer?: number; lastMessageAt?: Date }>>();
		const keptThread = threads.find((thread) => thread.customerId.equals(keepId));
		const sourceThreads = threads.filter((thread) => !thread.customerId.equals(keepId));
		let targetThreadId = keptThread?._id;
		if (!targetThreadId && sourceThreads.length > 0) {
			// No thread on the kept customer: adopt the first duplicate's thread as-is.
			const adopted = sourceThreads.shift()!;
			await Inquiry.updateOne({ _id: adopted._id }, { $set: { customerId: keepId } });
			targetThreadId = adopted._id;
		}
		for (const source of sourceThreads) {
			const merged = await mergeInquiryMessagesInto({ _id: source._id }, { _id: targetThreadId! });
			const summary: Record<string, unknown> = { messageCount: merged.messageCount, messagesMigratedAt: new Date() };
			if (merged.lastMessage) {
				summary.lastMessageAt = merged.lastMessage.createdAt;
				summary.lastMessagePreview = merged.lastMessage.body.slice(0, INQUIRY_PREVIEW_MAX_LENGTH);
				summary.lastMessageAuthor = merged.lastMessage.author;
			}
			await Inquiry.updateOne({ _id: targetThreadId }, { $set: summary, $inc: { unreadByTeam: source.unreadByTeam ?? 0, unreadByCustomer: source.unreadByCustomer ?? 0 } });
			await Inquiry.deleteOne({ _id: source._id });
			report.inquiriesMerged += 1;
		}

		// 4. Profile fields.
		const update: Record<string, unknown> = mergeCustomerFields(keep, duplicates);
		const addToSet: Record<string, unknown> = {};
		const set: Record<string, unknown> = { ...update };
		const inc: Record<string, number> = {};
		for (const field of UNION_ARRAY_FIELDS) {
			if (Customer.schema.path(field)) {
				const values = duplicates.flatMap((customer) => (Array.isArray(customer[field]) ? (customer[field] as unknown[]) : []));
				if (values.length > 0) {
					addToSet[field] = { $each: values };
				}
			}
		}
		for (const flag of OR_FLAGS) {
			if (Customer.schema.path(flag) && keep[flag] !== true && duplicates.some((customer) => customer[flag] === true)) {
				set[flag] = true;
			}
		}
		for (const counter of SUM_COUNTERS) {
			if (Customer.schema.path(counter)) {
				const total = duplicates.reduce((sum, customer) => sum + (typeof customer[counter] === "number" ? (customer[counter] as number) : 0), 0);
				if (total > 0) {
					inc[counter] = total;
				}
			}
		}
		const customerUpdate: Record<string, unknown> = {};
		if (Object.keys(set).length > 0) customerUpdate.$set = set;
		if (Object.keys(addToSet).length > 0) customerUpdate.$addToSet = addToSet;
		if (Object.keys(inc).length > 0) customerUpdate.$inc = inc;
		if (Object.keys(customerUpdate).length > 0) {
			await Customer.updateOne({ _id: keepId }, customerUpdate);
		}

		// 5. Remove the duplicates (their references now point at `keepId`).
		await Customer.deleteMany({ _id: { $in: mergeIds } });
	}

	// 6. Canonical phone on the kept record (after duplicates are gone, so a unique index can't block it).
	if (group.normalizeKeptPhone) {
		await Customer.updateOne({ _id: keepId }, { $set: { phoneNumber: group.canonicalPhone } });
	}
	return report;
}
