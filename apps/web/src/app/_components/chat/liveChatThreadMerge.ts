/**
 * Pure thread-merge helpers for the live chat widget's polling / send paths.
 */
import { mergeChatMessagesById, type ChatMessage, type ChatThread } from "@store/shared";

/**
 * Newest *server* message timestamp in a list, ignoring optimistic `local-`
 * stubs. Used as the poll cursor so we never send the client clock (which can
 * run ahead of the server and skip messages) as `since`.
 */
export function newestServerCreatedAt(messages: ChatMessage[]): string | null {
	let newest: string | null = null;
	for (const message of messages) {
		if (message.id.startsWith("local-")) {
			continue;
		}
		if (!newest || new Date(message.createdAt) > new Date(newest)) {
			newest = message.createdAt;
		}
	}
	return newest;
}

/**
 * Merge a `?since=` poll result into the loaded thread: drops optimistic
 * `local-` customer stubs that the poll now covers with real messages
 * (matched by body, counted so duplicates resolve one-for-one), then merges
 * by id so already-shown history and older pages stay put.
 */
export function mergePolledThread(prev: ChatThread | null, fresh: ChatThread): ChatThread {
	if (!prev) return fresh;

	// Deduplicate optimistic messages if the real one arrived via polling
	const prevRealBodies = new Map<string, number>();
	for (const m of prev.messages) {
		if (m.author === "customer" && !m.id.startsWith("local-")) {
			const b = m.body.trim();
			prevRealBodies.set(b, (prevRealBodies.get(b) || 0) + 1);
		}
	}

	const freshRealBodies = new Map<string, number>();
	for (const m of fresh.messages) {
		if (m.author === "customer") {
			const b = m.body.trim();
			freshRealBodies.set(b, (freshRealBodies.get(b) || 0) + 1);
		}
	}

	const newlyArrivedCounts = new Map<string, number>();
	for (const [b, freshCount] of freshRealBodies.entries()) {
		const prevCount = prevRealBodies.get(b) || 0;
		if (freshCount > prevCount) {
			newlyArrivedCounts.set(b, freshCount - prevCount);
		}
	}

	const filteredPrevMessages = prev.messages.filter((m) => {
		if (m.id.startsWith("local-")) {
			const b = m.body.trim();
			const availableToDrop = newlyArrivedCounts.get(b) || 0;
			if (availableToDrop > 0) {
				newlyArrivedCounts.set(b, availableToDrop - 1);
				return false; // Drop this local message, it's covered by a new real one
			}
		}
		return true;
	});

	return {
		...fresh,
		messages: mergeChatMessagesById(filteredPrevMessages, fresh.messages),
		hasMoreOlder: prev.hasMoreOlder ?? fresh.hasMoreOlder,
	};
}
