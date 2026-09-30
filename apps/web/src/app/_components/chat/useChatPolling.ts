"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import { createChatTransport, mergeChatMessagesById, type ChatThread, type ChatTransport } from "@store/shared";

import type { ChatSettings } from "@/lib/chat/chatSettings";
import { fetchChatBootstrap, fetchChatThread, markChatThreadRead, pollChatThread } from "@/lib/chat/transport";

import { mergePolledThread, newestServerCreatedAt } from "./liveChatThreadMerge";

/** How long to show "typing…" / poll fast after a send while the assistant replies in the background. */
const AWAIT_REPLY_WINDOW_MS = 45_000;

interface UseChatPollingArgs {
	settings: ChatSettings | null;
	siteName: string;
	activeThreadIdRef: MutableRefObject<string | null>;
	/** Server-derived poll cursor — the newest persisted message we've seen. */
	pollCursorRef: MutableRefObject<string | null>;
	lastActivityAtRef: MutableRefObject<number>;
	setActiveThread: Dispatch<SetStateAction<ChatThread | null>>;
	setActiveThreadId: Dispatch<SetStateAction<string | null>>;
}

/**
 * Owns the chat poll loop (`createChatTransport`): the `?since=` fast path,
 * bootstrap fallback / thread self-heal, unread tab title, and the
 * "assistant reply pending" typing window + fast-poll burst.
 */
export function useChatPolling({ settings, siteName, activeThreadIdRef, pollCursorRef, lastActivityAtRef, setActiveThread, setActiveThreadId }: UseChatPollingArgs) {
	const [isReconnecting, setIsReconnecting] = useState(false);
	/** Background assistant reply in flight (POST returned `assistantPending`). */
	const [isAwaitingReply, setIsAwaitingReply] = useState(false);
	const transportRef = useRef<ChatTransport | null>(null);
	const awaitingReplyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const baseTitleRef = useRef<string | null>(null);

	useEffect(() => {
		if (!settings) return;
		const transport = createChatTransport({
			pollIntervalMsFocused: settings.pollIntervalMsFocused,
			pollIntervalMsBlurred: settings.pollIntervalMsBlurred,
			onError: () => {
				// A failed tick just means we couldn't reach the server this cycle —
				// surface a subtle "reconnecting" hint; the next tick clears it.
				setIsReconnecting(true);
			},
			onTick: async () => {
				const threadId = activeThreadIdRef.current;
				// Compose view (no conversation yet): nothing to poll.
				if (!threadId) return;

				// Fast path: one `?since=` poll (304 when unchanged). The bootstrap
				// is only needed without a cursor or when the poll fails.
				let since: string | null | undefined = pollCursorRef.current;
				let polled: ChatThread | null | undefined;
				if (since) {
					try {
						polled = await pollChatThread(threadId, since, `"${since}"`);
					} catch {
						polled = undefined;
					}
				}
				if (polled === undefined) {
					const bootstrap = await fetchChatBootstrap();
					// Self-heal if the active thread id vanished (e.g. guest→customer
					// merge): switch to the surviving thread rather than poll a 404.
					if (!bootstrap.threads.some((t) => t.id === threadId)) {
						setIsReconnecting(false);
						if (bootstrap.threads.length > 0) {
							setActiveThreadId(bootstrap.threads[0].id);
						}
						return;
					}
					since = pollCursorRef.current ?? bootstrap.threads.find((t) => t.id === threadId)?.lastMessageAt;
					polled = since ? await pollChatThread(threadId, since, `"${since}"`) : null;
				}
				setIsReconnecting(false);
				if (since) {
					// Poll returns only messages at/after `since`; merge them into the
					// loaded page so already-shown history (and older pages) stay put.
					const fresh = polled ?? null;
					if (fresh) {
						pollCursorRef.current = newestServerCreatedAt(fresh.messages) ?? pollCursorRef.current;
						const newReply = fresh.messages.some((m) => m.author === "agent" || m.author === "assistant");
						if (newReply) {
							if (awaitingReplyTimerRef.current) {
								clearTimeout(awaitingReplyTimerRef.current);
								awaitingReplyTimerRef.current = null;
							}
							setIsAwaitingReply(false);
							transport.settleReply();
						}
						if (newReply && document.hidden) {
							if (!baseTitleRef.current) baseTitleRef.current = document.title;
							document.title = `*New message · ${siteName}`;
						}
						lastActivityAtRef.current = Date.now();
						transport.touch();
						setActiveThread((prev) => mergePolledThread(prev, fresh));
						markChatThreadRead(threadId).catch(() => undefined); // best-effort read receipt
					}
				} else {
					const fresh = await fetchChatThread(threadId);
					pollCursorRef.current = newestServerCreatedAt(fresh.messages);
					setActiveThread(fresh);
					markChatThreadRead(threadId).catch(() => undefined); // best-effort read receipt
				}
			},
		});
		transport.start();
		transportRef.current = transport;
		// Visibility resume / hidden-tab pause is handled inside the transport.
		return () => {
			transportRef.current = null;
			transport.stop();
			if (baseTitleRef.current) {
				document.title = baseTitleRef.current;
				baseTitleRef.current = null;
			}
		};
	}, [settings, siteName, activeThreadIdRef, pollCursorRef, lastActivityAtRef, setActiveThread, setActiveThreadId]);

	useEffect(
		() => () => {
			if (awaitingReplyTimerRef.current) clearTimeout(awaitingReplyTimerRef.current);
		},
		[],
	);

	/** The assistant replies in the background — show typing + poll fast until it lands. */
	const awaitAssistantReply = useCallback((pending: boolean | undefined) => {
		if (!pending) return;
		setIsAwaitingReply(true);
		transportRef.current?.expectReply(AWAIT_REPLY_WINDOW_MS);
		if (awaitingReplyTimerRef.current) clearTimeout(awaitingReplyTimerRef.current);
		awaitingReplyTimerRef.current = setTimeout(() => {
			awaitingReplyTimerRef.current = null;
			setIsAwaitingReply(false);
		}, AWAIT_REPLY_WINDOW_MS);
	}, []);

	return { isReconnecting, isAwaitingReply, awaitAssistantReply };
}

interface UseChatRefocusSyncArgs {
	refreshBootstrap: () => Promise<{ threads: Array<{ id: string }> } | null>;
	activeThreadIdRef: MutableRefObject<string | null>;
	pollCursorRef: MutableRefObject<string | null>;
	setActiveThread: Dispatch<SetStateAction<ChatThread | null>>;
	setActiveThreadId: Dispatch<SetStateAction<string | null>>;
}

/**
 * On window focus (e.g. returning from the sign-in redirect), re-bootstrap and
 * refresh the open thread so the guest gate clears and missed messages merge in.
 */
export function useChatRefocusSync({ refreshBootstrap, activeThreadIdRef, pollCursorRef, setActiveThread, setActiveThreadId }: UseChatRefocusSyncArgs) {
	useEffect(() => {
		async function onFocus() {
			const data = await refreshBootstrap();
			if (!data) return;
			const threadId = activeThreadIdRef.current;
			// A guest thread can be merged into the canonical customer thread on
			// sign-in (the guest doc is then gone). Re-point at the surviving thread
			// instead of polling a deleted id; the activeThreadId effect loads it.
			if (threadId && !data.threads.some((thread) => thread.id === threadId)) {
				if (data.threads.length > 0) {
					setActiveThreadId(data.threads[0].id);
				}
				return;
			}
			if (!threadId) return;
			try {
				const thread = await fetchChatThread(threadId);
				pollCursorRef.current = newestServerCreatedAt(thread.messages) ?? pollCursorRef.current;
				// Merge (don't replace) so any older pages already scrolled into view
				// survive the refocus.
				setActiveThread((prev) =>
					prev
						? {
								...thread,
								messages: mergeChatMessagesById(prev.messages, thread.messages),
								hasMoreOlder: prev.hasMoreOlder ?? thread.hasMoreOlder,
							}
						: thread,
				);
			} catch {
				// Keep the current thread; the poll loop recovers on the next tick.
			}
		}
		function handleFocus() {
			void onFocus();
		}
		window.addEventListener("focus", handleFocus);
		return () => window.removeEventListener("focus", handleFocus);
	}, [refreshBootstrap, activeThreadIdRef, pollCursorRef, setActiveThread, setActiveThreadId]);
}
