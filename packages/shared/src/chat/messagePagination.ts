/**
 * Chat message pagination. Messages live in the `InquiryMessage` collection
 * (legacy threads still embed them in `Inquiry.messages`; see
 * `packages/db/src/inquiryMessages.ts`) and are ordered oldest → newest. The thread loads only the most recent page; scrolling
 * up requests older pages via a `before` cursor (the oldest loaded message id).
 * Polling requests only messages newer than the client's cursor. The client
 * merges every response into one timeline by id.
 */

import { toMillis } from "../wireCoercion";

export const CHAT_MESSAGE_PAGE_SIZE = 5;

interface PageableMessage {
	_id?: unknown;
	createdAt?: unknown;
}

export interface ChatMessageSliceParams {
	/** Oldest loaded message id — return the page immediately older than it. */
	beforeId?: string | null;
	/** Poll cursor (ms) — return only messages created after this instant. */
	sinceMillis?: number | null;
	limit?: number;
}

export interface ChatMessageSlice {
	start: number;
	end: number;
	/** True when messages older than `start` exist (drives "load more"). */
	hasMoreOlder: boolean;
}

function idString(value: unknown): string {
	return value == null ? "" : String(value);
}

/**
 * Resolve `[start, end)` indices into an oldest→newest message array for the
 * requested page, plus whether older messages remain before the slice.
 */
export function sliceChatMessages(
	messages: PageableMessage[],
	{ beforeId = null, sinceMillis = null, limit = CHAT_MESSAGE_PAGE_SIZE }: ChatMessageSliceParams = {},
): ChatMessageSlice {
	const total = messages.length;

	if (beforeId) {
		const index = messages.findIndex((message) => idString(message._id) === beforeId);
		const end = index === -1 ? 0 : index;
		const start = Math.max(0, end - limit);
		return { start, end, hasMoreOlder: start > 0 };
	}

	if (sinceMillis !== null) {
		// Inclusive (`>=`): re-deliver the boundary message rather than risk
		// skipping a message that shares the cursor's millisecond. The client
		// de-dupes by id on merge, so the overlap is harmless.
		let start = total;
		for (let index = 0; index < total; index += 1) {
			if (toMillis(messages[index].createdAt) >= sinceMillis) {
				start = index;
				break;
			}
		}
		return { start, end: total, hasMoreOlder: start > 0 };
	}

	const start = Math.max(0, total - limit);
	return { start, end: total, hasMoreOlder: start > 0 };
}

/**
 * Merge incoming wire messages into the existing timeline, de-duplicating by
 * id and keeping chronological order. Used by both clients to fold poll /
 * older-page responses into one list.
 */
export function mergeChatMessagesById<T extends { id: string; createdAt: string }>(existing: T[], incoming: T[]): T[] {
	const byId = new Map<string, T>();
	for (const message of existing) {
		byId.set(message.id, message);
	}
	for (const message of incoming) {
		byId.set(message.id, message);
	}
	return [...byId.values()].sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
}

/**
 * Total order for stored (DB-shape) messages: `createdAt`, then `_id` to break
 * ties between messages created in the same millisecond. Matches the
 * `{ inquiryId: 1, createdAt: 1, _id: 1 }` index order of `InquiryMessage`.
 */
export function compareStoredChatMessages(left: PageableMessage, right: PageableMessage): number {
	const byTime = toMillis(left.createdAt) - toMillis(right.createdAt);
	if (byTime !== 0) {
		return byTime;
	}
	const leftId = idString(left._id);
	const rightId = idString(right._id);
	return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

/**
 * Merge several stored-message sources (legacy embedded array + collection
 * rows) into one oldest → newest timeline, de-duplicated by `_id`. A later
 * source wins on a duplicate id, so pass the authoritative source (the
 * collection) last. Messages without an id are kept as-is.
 */
export function mergeStoredChatMessages<T extends PageableMessage>(...sources: T[][]): T[] {
	const byId = new Map<string, T>();
	const withoutId: T[] = [];
	for (const source of sources) {
		for (const message of source) {
			const id = idString(message._id);
			if (id) {
				byId.set(id, message);
			} else {
				withoutId.push(message);
			}
		}
	}
	return [...byId.values(), ...withoutId].sort(compareStoredChatMessages);
}

/**
 * Resolve one page of an in-memory, oldest → newest stored timeline (latest
 * page, `before` cursor page, or `since` poll) — `sliceChatMessages` applied.
 */
export function pageStoredChatMessages<T extends PageableMessage>(messages: T[], params: ChatMessageSliceParams = {}): { messages: T[]; hasMoreOlder: boolean } {
	const slice = sliceChatMessages(messages, params);
	return { messages: messages.slice(slice.start, slice.end), hasMoreOlder: slice.hasMoreOlder };
}
