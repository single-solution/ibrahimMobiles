import type { ChatMessage } from "./types";

/** Guest preview messages before sign-in is required. */
export const CHAT_GUEST_MESSAGE_LIMIT = 5;

export function isAnonymousChatPhone(phoneNumber: string): boolean {
	return phoneNumber.startsWith("anon:");
}

export function countCustomerChatMessages(messages: Pick<ChatMessage, "author">[]): number {
	return messages.filter((message) => message.author === "customer").length;
}

/**
 * True when a guest preview thread has used its free customer messages.
 * Pass `customerMessageCount` (e.g. an indexed count from the
 * `InquiryMessage` collection) instead of loading every message; `messages`
 * is the legacy in-memory fallback.
 */
export function guestChatLoginRequired(input: {
	customerId?: string;
	phoneNumber: string;
	guestMessageLimit: number;
	messages?: Pick<ChatMessage, "author">[];
	customerMessageCount?: number;
}): boolean {
	if (input.customerId) {
		return false;
	}
	if (!isAnonymousChatPhone(input.phoneNumber)) {
		return false;
	}
	const count = input.customerMessageCount ?? countCustomerChatMessages(input.messages ?? []);
	return count >= input.guestMessageLimit;
}
