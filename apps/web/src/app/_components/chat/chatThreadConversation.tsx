"use client";

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";

import { CHAT_GUEST_MESSAGE_LIMIT, classNames, type ChatThread, scheduleStateUpdate } from "@store/shared";

import { ChatMessageBubble, ChatMessageDayDivider, ChatTypingIndicator, chatWelcomeMessage, groupChatMessagesByDay } from "@/app/_components/chat/chatMessageUi";

import { ChatComposer } from "./chatComposer";

/**
 * Human pacing model for bot bubbles (2x faster than the original 20ms/100ms rates).
 * Tables cap lower so long deal/comparison bubbles do not stall the chat.
 */
const STAGGER_GAP_MS = 125;
const TYPING_MS_PER_CHAR = 10;
const READING_MS_PER_CHAR = 50;
const MAX_TYPING_MS = 2500;
const MAX_READING_MS = 1200;

function estimateTypingDelayMs(body: string): number {
	if (/^\|/m.test(body.trim())) {
		return Math.min(1500, 300 + body.length * 4);
	}
	return Math.min(MAX_TYPING_MS, body.length * TYPING_MS_PER_CHAR);
}

function estimateReadingDelayMs(customerBody: string): number {
	return Math.min(MAX_READING_MS, customerBody.length * READING_MS_PER_CHAR);
}

interface ThreadConversationProps {
	thread: ChatThread;
	onSend: (body: string) => Promise<void>;
	initialDraft?: string;
	onDraftConsumed?: () => void;
	loginRequired: boolean;
	signInHref: string;
	previewMessagesLeft: number | null;
	guestMessageLimit: number;
	welcomeMessageGuest?: string;
	welcomeMessageCustomer?: string;
	assistantEnabled: boolean;
	hasMoreOlder: boolean;
	isLoadingOlder: boolean;
	onLoadOlder: () => void;
	/** Assistant reply is being generated in the background — show typing dots. */
	isAwaitingReply?: boolean;
}

const LOAD_OLDER_SCROLL_THRESHOLD_PX = 80;

export function ThreadConversation({
	thread,
	onSend,
	initialDraft = "",
	onDraftConsumed,
	loginRequired,
	signInHref,
	previewMessagesLeft,
	guestMessageLimit,
	welcomeMessageGuest,
	welcomeMessageCustomer,
	assistantEnabled,
	hasMoreOlder,
	isLoadingOlder,
	onLoadOlder,
	isAwaitingReply = false,
}: ThreadConversationProps) {
	const messageListRef = useRef<HTMLDivElement>(null);
	const [draft, setDraft] = useState(initialDraft);
	const [sending, setSending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (initialDraft) {
			scheduleStateUpdate(() => {
				setDraft(initialDraft);
				onDraftConsumed?.();
			});
		}
	}, [initialDraft, onDraftConsumed]);

	// ── Staggered reveal ──────────────────────────────────────────────────────
	// The bot can answer in several bubbles. To feel like real texting, reveal
	// the first bubble immediately, then drip the rest one at a time with a
	// typing pause between. Customer/agent messages always show instantly.
	const messagesRef = useRef(thread.messages);
	const revealedIdsRef = useRef<Set<string>>(new Set(thread.messages.map((message) => message.id)));

	useEffect(() => {
		messagesRef.current = thread.messages;
	});
	const queueRef = useRef<string[]>([]);
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	// Reading/comprehension delay to prepend to the first bubble of a reply.
	const readDelayRef = useRef(0);
	const [, bumpReveal] = useReducer((count: number) => count + 1, 0);
	const [botActivity, setBotActivity] = useState<"reading" | "typing" | false>(false);

	const visibleMessages = thread.messages.filter((message) => revealedIdsRef.current.has(message.id));
	const lastVisibleId = visibleMessages[visibleMessages.length - 1]?.id;
	const firstVisibleId = visibleMessages[0]?.id;

	const pump = useCallback(function doPump() {
		const nextId = queueRef.current[0];
		if (nextId === undefined) {
			timerRef.current = null;
			setBotActivity(false);
			return;
		}
		const nextBody = messagesRef.current.find((message) => message.id === nextId)?.body ?? "";
		// The first bubble carries the one-time read/understand beat; the rest
		// only their own typing time.
		const startGap = readDelayRef.current;
		readDelayRef.current = 0;

		const typeAndReveal = () => {
			setBotActivity("typing");
			timerRef.current = setTimeout(() => {
				queueRef.current.shift();
				revealedIdsRef.current.add(nextId);
				bumpReveal();
				setBotActivity(false);
				timerRef.current = setTimeout(() => doPump(), STAGGER_GAP_MS);
			}, estimateTypingDelayMs(nextBody));
		};

		if (startGap > 0) {
			setBotActivity("reading"); // Show activity during reading phase to avoid blank gaps
			timerRef.current = setTimeout(typeAndReveal, startGap);
		} else {
			typeAndReveal();
		}
	}, []);

	useEffect(() => {
		const newOnes = thread.messages.filter((message) => !revealedIdsRef.current.has(message.id) && !queueRef.current.includes(message.id));
		if (newOnes.length === 0) return;

		// Newest already-revealed timestamp: messages older than this are a
		// prepended history page (scroll-up) and must show instantly, never paced.
		let latestRevealedAt = 0;
		for (const message of messagesRef.current) {
			if (revealedIdsRef.current.has(message.id)) {
				latestRevealedAt = Math.max(latestRevealedAt, new Date(message.createdAt).getTime());
			}
		}

		let revealedAny = false;
		for (const message of newOnes) {
			const isHistorical = new Date(message.createdAt).getTime() < latestRevealedAt;
			// Live assistant bubbles are paced (read + type); customer/agent messages
			// and any prepended history always show instantly.
			if (message.author === "assistant" && !isHistorical) {
				queueRef.current.push(message.id);
			} else {
				revealedIdsRef.current.add(message.id);
				revealedAny = true;
			}
		}
		if (revealedAny) bumpReveal();
		if (queueRef.current.length > 0 && !timerRef.current) {
			const lastCustomer = [...messagesRef.current].reverse().find((message) => message.author === "customer");
			readDelayRef.current = estimateReadingDelayMs(lastCustomer?.body ?? "");
			pump();
		}
	}, [thread.messages, pump]);

	useEffect(
		() => () => {
			if (timerRef.current) clearTimeout(timerRef.current);
		},
		[],
	);

	// Whether the reader was near the bottom *before* the latest message
	// arrived. Measuring after render fails for tall replies (a long bot
	// answer pushes the new distance past any threshold), so we record it
	// from scroll events instead and default to pinned.
	const stickToBottomRef = useRef(true);
	// Captured at the moment a scroll-up triggers an older-page load so the
	// viewport can be re-anchored after the prepended messages reflow.
	const olderAnchorRef = useRef<{ height: number; top: number } | null>(null);

	function handleMessageListScroll() {
		const el = messageListRef.current;
		if (!el) return;
		stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
		if (el.scrollTop < LOAD_OLDER_SCROLL_THRESHOLD_PX && hasMoreOlder && !isLoadingOlder) {
			olderAnchorRef.current = { height: el.scrollHeight, top: el.scrollTop };
			onLoadOlder();
		}
	}

	// New bubble (or typing dots) landed: snap to bottom if already pinned.
	// rAF lets attachment/image reflow settle before we measure scrollHeight.
	useEffect(() => {
		const el = messageListRef.current;
		if (!el || !stickToBottomRef.current) return;
		requestAnimationFrame(() => {
			el.scrollTop = el.scrollHeight;
		});
	}, [lastVisibleId, sending, botActivity, isAwaitingReply]);

	// After an older page prepends, keep the viewport on the message the reader
	// was looking at by restoring the pre-load scroll offset.
	useLayoutEffect(() => {
		const el = messageListRef.current;
		const anchor = olderAnchorRef.current;
		if (!el || !anchor) return;
		el.scrollTop = el.scrollHeight - anchor.height + anchor.top;
		olderAnchorRef.current = null;
	}, [firstVisibleId]);

	// Opening a thread (or switching threads) reveals all history instantly and
	// jumps to the newest message.
	useEffect(() => {
		revealedIdsRef.current = new Set(messagesRef.current.map((message) => message.id));
		queueRef.current = [];
		if (timerRef.current) {
			clearTimeout(timerRef.current);
			timerRef.current = null;
		}

		setBotActivity(false);
		bumpReveal();
		const el = messageListRef.current;
		if (!el) return;
		stickToBottomRef.current = true;
		el.scrollTop = el.scrollHeight;
	}, [thread.id]);

	const groupedMessages = groupChatMessagesByDay(visibleMessages);

	async function sendDraft() {
		if (loginRequired || draft.trim().length === 0 || sending) {
			return;
		}
		const body = draft.trim();
		setSending(true);
		setError(null);
		setDraft("");
		try {
			await onSend(body);
		} catch (err) {
			setDraft(body);
			setError(err instanceof Error ? err.message : "Send failed.");
		} finally {
			setSending(false);
		}
	}

	return (
		<>
			{thread.assistantPaused ? <AssistantPausedNotice reason={thread.assistantPauseReason} /> : null}
			<div ref={messageListRef} onScroll={handleMessageListScroll} className="flex-1 space-y-3 overflow-y-auto bg-[var(--color-canvas-deep)] px-3 py-3">
				{(hasMoreOlder || isLoadingOlder) && (
					<div className="flex justify-center py-1">
						<span
							aria-label="Loading earlier messages"
							className={classNames("block size-4 rounded-full border-2 border-[var(--color-ink-300)] border-r-transparent", isLoadingOlder ? "animate-spin" : "opacity-0")}
						/>
					</div>
				)}
				{groupedMessages.map((group) => (
					<div key={group.day} className="space-y-2">
						<ChatMessageDayDivider label={group.day} />
						{group.messages.map((message) => (
							<ChatMessageBubble key={message.id} message={message} />
						))}
					</div>
				))}
				{assistantEnabled && !thread.assistantPaused && (botActivity || isAwaitingReply) && (
					<ChatTypingIndicator label={botActivity === "reading" || !botActivity ? "Just a moment..." : undefined} />
				)}
				{thread.messages.length === 0 && (
					<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-4 py-3.5 text-[length:var(--chat-font-body)] leading-relaxed text-[var(--color-ink-600)] shadow-[var(--shadow-sm)]">
						{chatWelcomeMessage({
							audience: thread.customerId ? "customer" : "guest",
							guestMessageLimit,
							welcomeMessageGuest,
							welcomeMessageCustomer,
						})}
					</div>
				)}
			</div>
			{error && (
				<div className="border-t border-[var(--color-danger-200)] bg-[var(--color-danger-50)] px-3 py-1.5 text-[length:var(--chat-font-small)] text-[var(--color-danger-700)]">
					{error}
				</div>
			)}
			{loginRequired ? (
				<ChatLoginGate signInHref={signInHref} />
			) : (
				<>
					{previewMessagesLeft !== null && previewMessagesLeft <= 2 && (
						<p className="border-t border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)] px-3 py-1.5 text-center text-[length:var(--chat-font-small)] text-[var(--color-ink-500)]">
							{previewMessagesLeft === 1 ? "Last preview message — sign in after this to continue." : `${previewMessagesLeft} preview messages left before sign-in.`}
						</p>
					)}
					<ChatComposer draft={draft} onDraftChange={setDraft} onSubmit={sendDraft} sending={sending} placeholder="Type a message" ariaLabel="Type a message" />
				</>
			)}
		</>
	);
}

function AssistantPausedNotice(_props: { reason?: ChatThread["assistantPauseReason"] }) {
	return (
		<div
			role="status"
			className="flex items-start gap-2 border-b border-[var(--color-warn-200)] bg-[var(--color-warn-50)] px-3 py-2.5 text-[length:var(--chat-font-small)] leading-relaxed text-[var(--color-warn-900)]"
		>
			<AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
			<span>
				<strong className="font-semibold">Your chat needs personal attention.</strong> Automated help is paused for now — you can still send messages here and our team will follow
				up as soon as we can.
			</span>
		</div>
	);
}

function ChatLoginGate({ signInHref }: { signInHref: string }) {
	return (
		<div className="border-t border-[var(--color-ink-100)] bg-[var(--color-surface)] px-4 py-4">
			<p className="text-center text-[length:var(--chat-font-body)] font-medium text-[var(--color-ink-800)]">Sign in to keep chatting</p>
			<p className="mx-auto mt-1 max-w-prose text-center text-[length:var(--chat-font-body)] leading-relaxed text-[var(--color-ink-600)]">
				You&apos;ve used your {CHAT_GUEST_MESSAGE_LIMIT} free preview messages. Sign in to continue this conversation and get order updates.
			</p>
			<Link
				href={signInHref}
				className="tap mt-3 flex h-10 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-accent-500)] text-[length:var(--chat-font-body)] font-semibold text-[var(--color-ink-900)] hover:bg-[var(--color-accent-600)]"
			>
				Sign in
			</Link>
		</div>
	);
}
