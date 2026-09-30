/**
 * Data access for chat messages (`InquiryMessage` collection).
 *
 * Messages used to be embedded in `Inquiry.messages`; they now live in their
 * own collection. Every read / write path goes through these helpers so the
 * transition stays invisible to the apps.
 *
 * Fallback design (lazy migrate on write + read-merge):
 *
 *  - WRITE: `appendInquiryMessages` first migrates a legacy thread (copies its
 *    embedded messages into the collection by their original `_id`, then
 *    clears `messages` and stamps `messagesMigratedAt`), then inserts the new
 *    message(s) and applies the denormalised summary update (`lastMessage*`,
 *    unread counters, `messageCount`) in one atomic `updateOne`. The message
 *    is inserted BEFORE the summary moves, so a poll that sees the new
 *    `lastMessageAt` (ETag) always finds the message.
 *  - READ: a thread is served straight from the indexed collection once it is
 *    migrated and its embedded array is empty. Otherwise (never written since
 *    deploy, or a lazy migration lost a race with a legacy writer) both
 *    sources are merged in memory, de-duplicated by `_id` and sorted by
 *    `createdAt, _id` — correct whatever state the thread is in.
 *  - `scripts/migrate-inquiry-messages.mjs` migrates every thread in bulk so
 *    the merge path eventually goes unused.
 *
 * The clear step only succeeds when the embedded array still has the length
 * that was copied (`$size` guard), so a message pushed concurrently by an old
 * app instance is never dropped — it simply stays embedded and is merged on
 * read until the next migration pass picks it up.
 */

import { Types } from "mongoose";
import type { AnyBulkWriteOperation } from "mongoose";

import { CHAT_MESSAGE_PAGE_SIZE, mergeStoredChatMessages, pageStoredChatMessages } from "@store/shared";

import { Inquiry, type InquiryAttachment, type InquiryMessageAttributes, type InquiryMessageAuthor } from "./models/Inquiry";
import { InquiryMessage, type InquiryMessageDocAttributes } from "./models/InquiryMessage";

/** The Inquiry fields these helpers need — a lean `Inquiry` doc satisfies it. */
export interface InquiryMessageSource {
	_id: Types.ObjectId;
	messages?: InquiryMessageAttributes[] | null;
	messagesMigratedAt?: Date | null;
	messageCount?: number | null;
}

export interface NewInquiryMessage {
	author: InquiryMessageAuthor;
	authorName?: string;
	authorUserId?: Types.ObjectId | string;
	body: string;
	attachments?: InquiryAttachment[];
	createdAt: Date;
}

/** Denormalised thread-summary change applied together with an append. */
export interface InquirySummaryUpdate {
	$set?: Record<string, unknown>;
	$inc?: Record<string, number>;
}

export interface ListInquiryMessagesOptions {
	/** Oldest loaded message id — return the page immediately older than it. */
	beforeId?: string | null;
	/** Poll cursor (ms) — return only messages created at/after this instant. */
	sinceMillis?: number | null;
	limit?: number;
}

export interface InquiryMessagePage {
	messages: InquiryMessageAttributes[];
	/** True when messages older than the page exist (drives "load more"). */
	hasMoreOlder: boolean;
}

const MIGRATE_ATTEMPTS = 3;
const TIMELINE_ASC = { createdAt: 1, _id: 1 } as const;
const TIMELINE_DESC = { createdAt: -1, _id: -1 } as const;

function embeddedOf(inquiry: Pick<InquiryMessageSource, "messages">): InquiryMessageAttributes[] {
	return Array.isArray(inquiry.messages) ? inquiry.messages : [];
}

/** True when a thread may still hold history in the legacy embedded array. */
export function inquiryUsesEmbeddedMessages(inquiry: InquiryMessageSource): boolean {
	return !inquiry.messagesMigratedAt || embeddedOf(inquiry).length > 0;
}

/** Idempotent copy of stored messages into the collection, keeping their `_id`. */
async function upsertStoredMessages(inquiryId: Types.ObjectId, messages: InquiryMessageAttributes[]): Promise<void> {
	if (messages.length === 0) {
		return;
	}
	const operations: AnyBulkWriteOperation<InquiryMessageDocAttributes>[] = messages.map((message) => {
		const { _id, ...rest } = message;
		return {
			updateOne: {
				filter: { _id: _id ?? new Types.ObjectId() },
				update: { $setOnInsert: { ...rest, inquiryId } },
				upsert: true,
			},
		};
	});
	// Raw driver write: the embedded subdocs were validated when stored; copy
	// them verbatim (attachment discriminator `kind` included).
	await InquiryMessage.collection.bulkWrite(operations as never, { ordered: false });
}

/**
 * Move a thread's embedded messages into the collection, then clear the
 * embedded array and stamp `messagesMigratedAt` + `messageCount`. Safe to run
 * repeatedly / concurrently. Returns false when the clear kept losing to a
 * concurrent legacy writer (the thread then keeps being read-merged).
 */
export async function migrateEmbeddedInquiryMessages(inquiryId: Types.ObjectId): Promise<boolean> {
	for (let attempt = 0; attempt < MIGRATE_ATTEMPTS; attempt += 1) {
		const doc = await Inquiry.findById(inquiryId).select({ messages: 1, messagesMigratedAt: 1 }).lean<{ messages?: InquiryMessageAttributes[]; messagesMigratedAt?: Date }>();
		if (!doc) {
			return false;
		}
		const embedded = embeddedOf(doc);
		await upsertStoredMessages(inquiryId, embedded);
		const messageCount = await InquiryMessage.countDocuments({ inquiryId });
		const sizeGuard = embedded.length === 0 ? { $or: [{ messages: { $size: 0 } }, { messages: { $exists: false } }] } : { messages: { $size: embedded.length } };
		const result = await Inquiry.updateOne({ _id: inquiryId, ...sizeGuard }, { $set: { messages: [], messageCount, messagesMigratedAt: doc.messagesMigratedAt ?? new Date() } });
		if (result.matchedCount > 0) {
			return true;
		}
	}
	return false;
}

/**
 * Append message(s) to a thread and apply the denormalised summary update.
 * Migrates a legacy thread first (see file header). Returns the stored
 * messages (with their new `_id`s).
 */
export async function appendInquiryMessages(
	inquiry: InquiryMessageSource,
	messages: NewInquiryMessage[],
	summaryUpdate: InquirySummaryUpdate = {},
): Promise<InquiryMessageAttributes[]> {
	if (messages.length === 0) {
		return [];
	}
	if (inquiryUsesEmbeddedMessages(inquiry)) {
		await migrateEmbeddedInquiryMessages(inquiry._id);
	}
	const inserted = await InquiryMessage.insertMany(messages.map((message) => ({ ...message, inquiryId: inquiry._id })));
	await Inquiry.updateOne(
		{ _id: inquiry._id },
		{
			...(summaryUpdate.$set ? { $set: summaryUpdate.$set } : {}),
			$inc: { ...summaryUpdate.$inc, messageCount: messages.length },
		},
	);
	return inserted.map((doc) => doc.toObject() as InquiryMessageAttributes);
}

/** Single-message convenience wrapper around `appendInquiryMessages`. */
export async function appendInquiryMessage(inquiry: InquiryMessageSource, message: NewInquiryMessage, summaryUpdate: InquirySummaryUpdate = {}): Promise<InquiryMessageAttributes> {
	const [stored] = await appendInquiryMessages(inquiry, [message], summaryUpdate);
	return stored;
}

/** Legacy / partially migrated thread: every message from both sources, oldest → newest. */
async function loadMergedTimeline(inquiry: InquiryMessageSource): Promise<InquiryMessageAttributes[]> {
	const rows = await InquiryMessage.find({ inquiryId: inquiry._id }).sort(TIMELINE_ASC).lean<InquiryMessageAttributes[]>();
	return mergeStoredChatMessages(embeddedOf(inquiry), rows);
}

function newestFirstToPage(rows: InquiryMessageAttributes[], limit: number): InquiryMessagePage {
	return { messages: rows.slice(0, limit).reverse(), hasMoreOlder: rows.length > limit };
}

/**
 * One page of a thread's messages, oldest → newest: the latest page, the page
 * before `beforeId`, or everything at/after `sinceMillis` (polls). Migrated
 * threads use indexed range queries only — a poll never loads the thread.
 */
export async function listInquiryMessages(inquiry: InquiryMessageSource, options: ListInquiryMessagesOptions = {}): Promise<InquiryMessagePage> {
	const limit = options.limit ?? CHAT_MESSAGE_PAGE_SIZE;
	const beforeId = options.beforeId ?? null;
	const sinceMillis = options.sinceMillis ?? null;

	if (inquiryUsesEmbeddedMessages(inquiry)) {
		return pageStoredChatMessages(await loadMergedTimeline(inquiry), { beforeId, sinceMillis, limit });
	}

	const inquiryId = inquiry._id;
	if (beforeId) {
		if (!Types.ObjectId.isValid(beforeId)) {
			return { messages: [], hasMoreOlder: false };
		}
		const cursor = await InquiryMessage.findOne({ _id: beforeId, inquiryId }).select({ createdAt: 1 }).lean<{ _id: Types.ObjectId; createdAt: Date }>();
		if (!cursor) {
			return { messages: [], hasMoreOlder: false };
		}
		const rows = await InquiryMessage.find({
			inquiryId,
			$or: [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor._id } }],
		})
			.sort(TIMELINE_DESC)
			.limit(limit + 1)
			.lean<InquiryMessageAttributes[]>();
		return newestFirstToPage(rows, limit);
	}

	if (sinceMillis !== null) {
		// Inclusive (`>=`) like `sliceChatMessages`: the client de-dupes by id.
		const rows = await InquiryMessage.find({ inquiryId, createdAt: { $gte: new Date(sinceMillis) } })
			.sort(TIMELINE_ASC)
			.lean<InquiryMessageAttributes[]>();
		return { messages: rows, hasMoreOlder: (inquiry.messageCount ?? 0) > rows.length };
	}

	const rows = await InquiryMessage.find({ inquiryId })
		.sort(TIMELINE_DESC)
		.limit(limit + 1)
		.lean<InquiryMessageAttributes[]>();
	return newestFirstToPage(rows, limit);
}

/** The most recent `limit` messages, oldest → newest (assistant history, last message). */
export async function listRecentInquiryMessages(inquiry: InquiryMessageSource, limit: number): Promise<InquiryMessageAttributes[]> {
	return (await listInquiryMessages(inquiry, { limit })).messages;
}

/** Count a thread's messages by one author (guest preview limit). */
export async function countInquiryMessagesByAuthor(inquiry: InquiryMessageSource, author: InquiryMessageAuthor): Promise<number> {
	if (inquiryUsesEmbeddedMessages(inquiry)) {
		return (await loadMergedTimeline(inquiry)).filter((message) => message.author === author).length;
	}
	return InquiryMessage.countDocuments({ inquiryId: inquiry._id, author });
}

/**
 * Customer read receipt: stamp `readByCustomerAt` on every unread agent
 * message (collection + any legacy embedded ones) and reset
 * `unreadByCustomer`.
 */
export async function markAgentMessagesReadByCustomer(inquiry: InquiryMessageSource, now: Date = new Date()): Promise<void> {
	await InquiryMessage.updateMany({ inquiryId: inquiry._id, author: "agent", readByCustomerAt: { $exists: false } }, { $set: { readByCustomerAt: now } });
	const hasEmbedded = embeddedOf(inquiry).length > 0;
	await Inquiry.updateOne(
		{ _id: inquiry._id },
		{ $set: { unreadByCustomer: 0, ...(hasEmbedded ? { "messages.$[unread].readByCustomerAt": now } : {}) } },
		hasEmbedded ? { arrayFilters: [{ "unread.author": "agent", "unread.readByCustomerAt": { $exists: false } }] } : {},
	);
}

export interface MergedInquiryMessagesResult {
	/** Newest message of the target thread after the merge, if any. */
	lastMessage: InquiryMessageAttributes | null;
	messageCount: number;
}

/**
 * Fold every message of `source` (e.g. a guest preview thread) into `target`
 * by re-pointing `inquiryId` — no copy of the history is loaded. Both threads
 * are migrated first so legacy embedded messages move too. When the target
 * already has messages, a leading assistant welcome on the source is dropped
 * so the merged timeline doesn't show a second greeting mid-history.
 * The caller deletes the source `Inquiry` afterwards.
 */
export async function mergeInquiryMessagesInto(source: InquiryMessageSource, target: InquiryMessageSource): Promise<MergedInquiryMessagesResult> {
	await Promise.all([migrateEmbeddedInquiryMessages(source._id), inquiryUsesEmbeddedMessages(target) ? migrateEmbeddedInquiryMessages(target._id) : Promise.resolve(true)]);

	// Anything still embedded on the source (lost a race with a legacy writer)
	// is copied into the collection before the move.
	const leftover = await Inquiry.findById(source._id).select({ messages: 1 }).lean<{ messages?: InquiryMessageAttributes[] }>();
	await upsertStoredMessages(source._id, embeddedOf(leftover ?? {}));

	const targetHasMessages = (await InquiryMessage.exists({ inquiryId: target._id })) !== null;
	if (targetHasMessages) {
		const first = await InquiryMessage.findOne({ inquiryId: source._id }).sort(TIMELINE_ASC).select({ author: 1 }).lean<{ _id: Types.ObjectId; author: InquiryMessageAuthor }>();
		if (first?.author === "assistant") {
			await InquiryMessage.deleteOne({ _id: first._id });
		}
	}

	await InquiryMessage.updateMany({ inquiryId: source._id }, { $set: { inquiryId: target._id } });

	const [lastMessage, messageCount] = await Promise.all([
		InquiryMessage.findOne({ inquiryId: target._id }).sort(TIMELINE_DESC).lean<InquiryMessageAttributes>(),
		InquiryMessage.countDocuments({ inquiryId: target._id }),
	]);
	return { lastMessage: lastMessage ?? null, messageCount };
}

/** Delete the messages of the given threads (call alongside `Inquiry` deletes). */
export async function deleteInquiryMessages(inquiryIds: Types.ObjectId[] | Types.ObjectId): Promise<number> {
	const ids = Array.isArray(inquiryIds) ? inquiryIds : [inquiryIds];
	if (ids.length === 0) {
		return 0;
	}
	const result = await InquiryMessage.deleteMany({ inquiryId: { $in: ids } });
	return result.deletedCount ?? 0;
}
