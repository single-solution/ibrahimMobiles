"use client";

/**
 * Real-time chat widget for the storefront.
 *
 * Each visitor (guest or signed-in) has exactly ONE persistent conversation,
 * so there is no thread list — the widget opens straight into it.
 *
 * Modes:
 *   - "loading"  — bootstrap fetch in flight.
 *   - "disabled" — admin toggled chat.enabled = false; render nothing.
 *   - "starting" — the conversation is being created.
 *   - "compose"  — no conversation yet; first-message composer.
 *   - "thread"   — the conversation; messages + composer.
 *
 * Polling (`createChatTransport`):
 *   - Tab focused → `pollIntervalMsFocused` (default/floor 10s).
 *   - Tab hidden → no polling; immediate poll when it becomes visible.
 *   - 15 min idle → paused until the visitor interacts / returns.
 *   - After a send with `assistantPending` → 3s burst until the background
 *     assistant reply lands (typing indicator shown meanwhile).
 *   - Each tick is a single `?since=` thread poll (304 when unchanged); the
 *     bootstrap is only re-fetched when there's no cursor or the poll fails.
 *
 * Optimistic sends append a `local-…` id immediately so the bubble
 * appears in <16ms; the server's reply replaces the optimistic
 * message with the persisted version.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import {
	customerChatSupportLabel,
	guestChatLoginRequired,
	isAnonymousChatPhone,
	countCustomerChatMessages,
	mergeChatMessagesById,
	type ChatMessage,
	type ChatThread,
} from "@store/shared";

import type { ChatSettings } from "@/lib/chat/chatSettings";
import type { OpenChatDetail } from "@/lib/chat/openChat";
import {
	fetchChatBootstrap,
	fetchChatThread,
	fetchOlderChatMessages,
	makeOptimisticMessage,
	sendChatMessage,
	startAnonymousChatThread,
	startCustomerChatThread,
	ChatRequestError,
} from "@/lib/chat/transport";
import { resolvePublicErrorMessage } from "@/lib/errors/publicErrorMessage";
import { useIsSignedIn } from "@/lib/auth/useIsSignedIn";
import { getChatPageContext } from "@/lib/chat/pageChatContext";

import { newestServerCreatedAt } from "./liveChatThreadMerge";
import { ChatOfflineShell, ChatShell, ComposeConversation, StartingConversation, SupportHintFooter, ThreadConversation, statusLabel } from "./liveChatWidgetViews";
import { useChatPolling, useChatRefocusSync } from "./useChatPolling";
import { useStoreSettings } from "@store/ui";

type WidgetView = "thread" | "starting" | "compose";

interface LiveChatWidgetProps {
	onCollapse?: () => void;
	initialOpenDetail?: OpenChatDetail | null;
	layout?: "popover" | "page";
}

export function LiveChatWidget({ onCollapse, initialOpenDetail = null, layout = "popover" }: LiveChatWidgetProps) {
	const { siteName, whatsappNumber } = useStoreSettings();
	const signedInFlag = useIsSignedIn();
	const prevSignedInRef = useRef<boolean | null>(null);
	const [bootstrapLoaded, setBootstrapLoaded] = useState(false);
	const [bootstrapError, setBootstrapError] = useState<string | null>(null);
	const [settings, setSettings] = useState<ChatSettings | null>(null);
	const [enabled, setEnabled] = useState(true);
	const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
	const [activeThread, setActiveThread] = useState<ChatThread | null>(null);
	const [view, setView] = useState<WidgetView>("compose");
	const [pendingFirstMessage, setPendingFirstMessage] = useState<ChatMessage | null>(null);
	const pathname = usePathname() ?? "/";
	const searchParams = useSearchParams();
	const signInHref = useMemo(() => {
		const next = `${pathname}${searchParams?.toString() ? `?${searchParams.toString()}` : ""}`;
		return `/account/sign-in?next=${encodeURIComponent(next)}`;
	}, [pathname, searchParams]);
	const [composerDraft, setComposerDraft] = useState("");
	const [isLoadingOlder, setIsLoadingOlder] = useState(false);
	const [isSignedInCustomer, setIsSignedInCustomer] = useState(false);
	const [composeSubjectName, setComposeSubjectName] = useState<string | undefined>(initialOpenDetail?.subjectProductName);
	const composeProductIdRef = useRef<string | undefined>(initialOpenDetail?.subjectProductId);
	const lastActivityAtRef = useRef(0);
	const activeThreadIdRef = useRef<string | null>(null);
	const activeThreadRef = useRef<ChatThread | null>(null);
	// Server-derived poll cursor — the newest persisted message we've seen.
	const pollCursorRef = useRef<string | null>(null);

	useEffect(() => {
		lastActivityAtRef.current = Date.now();
	}, []);

	useEffect(() => {
		activeThreadIdRef.current = activeThreadId;
		activeThreadRef.current = activeThread;
	}, [activeThreadId, activeThread]);

	const refreshBootstrap = useCallback(async () => {
		try {
			const data = await fetchChatBootstrap();
			setEnabled(data.enabled);
			setSettings(data.settings);
			setIsSignedInCustomer(data.isSignedInCustomer);
			return data;
		} catch (error) {
			setBootstrapError(resolvePublicErrorMessage(error, "Unable to load chat."));
			return null;
		}
	}, []);

	// Initial bootstrap.
	useEffect(() => {
		void (async () => {
			const data = await refreshBootstrap();
			setBootstrapLoaded(true);
			if (!data) return;
			if (initialOpenDetail?.initialBody) {
				setComposerDraft(initialOpenDetail.initialBody);
			}
			setComposeSubjectName(initialOpenDetail?.subjectProductName);
			composeProductIdRef.current = initialOpenDetail?.subjectProductId;
			// One conversation per visitor: open it, or compose the first message.
			if (data.threads.length === 0) {
				setView("compose");
			} else {
				setActiveThreadId(data.threads[0].id);
				setView("thread");
			}
		})();
	}, [refreshBootstrap, initialOpenDetail]);

	// React to auth flips (OTP sign-in / sign-out) without waiting for a tab
	// refocus — re-bootstrap so guest limits swap for the signed-in flow.
	useEffect(() => {
		if (signedInFlag === null) {
			return;
		}
		if (prevSignedInRef.current === null) {
			prevSignedInRef.current = signedInFlag;
			return;
		}
		if (prevSignedInRef.current !== signedInFlag) {
			prevSignedInRef.current = signedInFlag;
			void (async () => {
				const data = await refreshBootstrap();
				if (!data) return;
				const threadId = activeThreadIdRef.current;
				if (threadId && !data.threads.some((thread) => thread.id === threadId)) {
					if (data.threads.length > 0) {
						setActiveThreadId(data.threads[0].id);
					}
				}
			})();
		}
	}, [signedInFlag, refreshBootstrap]);

	// After sign-in redirect, refresh thread so guest gate clears.
	useChatRefocusSync({ refreshBootstrap, activeThreadIdRef, pollCursorRef, setActiveThread, setActiveThreadId });

	// Open the chosen thread whenever activeThreadId changes.
	useEffect(() => {
		if (!activeThreadId) return;
		let cancelled = false;
		void (async () => {
			try {
				const thread = await fetchChatThread(activeThreadId);
				if (!cancelled) {
					pollCursorRef.current = newestServerCreatedAt(thread.messages);
					setActiveThread(thread);
				}
			} catch {
				if (!cancelled) setActiveThread(null);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [activeThreadId]);

	const { isReconnecting, isAwaitingReply, awaitAssistantReply } = useChatPolling({
		settings,
		siteName,
		activeThreadIdRef,
		pollCursorRef,
		lastActivityAtRef,
		setActiveThread,
		setActiveThreadId,
	});

	async function handleComposeSend(body: string) {
		setBootstrapError(null);
		// Show the customer's message + typing indicator instantly so the first
		// send never feels frozen behind a blank "Starting chat…" screen.
		setPendingFirstMessage(makeOptimisticMessage({ body }));
		setView("starting");
		try {
			const pageContext = getChatPageContext();
			const thread = isSignedInCustomer
				? await startCustomerChatThread()
				: await startAnonymousChatThread({
						subjectProductId: composeProductIdRef.current,
						subjectProductName: composeSubjectName,
					});
			const fresh = await sendChatMessage(thread.id, body, {
				subjectProductId: pageContext.productId || composeProductIdRef.current,
				subjectProductName: pageContext.productName || composeSubjectName,
			});
			lastActivityAtRef.current = Date.now();
			pollCursorRef.current = newestServerCreatedAt(fresh.messages);
			setActiveThreadId(fresh.id);
			// Mount the thread with only the customer's message so the assistant
			// bubbles land as "new" and get the human typing pace (next frame),
			// instead of all appearing at once.
			setActiveThread({
				...fresh,
				messages: fresh.messages.filter((message) => message.author === "customer"),
			});
			setView("thread");
			setPendingFirstMessage(null);
			requestAnimationFrame(() => setActiveThread(fresh));
			awaitAssistantReply(fresh.assistantPending);
			void refreshBootstrap();
		} catch (error) {
			setBootstrapError(resolvePublicErrorMessage(error, "Could not start chat."));
			setPendingFirstMessage(null);
			setView("compose");
			throw error;
		}
	}

	async function handleSend(body: string) {
		if (!activeThread) return;
		const optimistic = makeOptimisticMessage({
			body,
			authorName: activeThread.customerName,
		});
		lastActivityAtRef.current = Date.now();
		setActiveThread({
			...activeThread,
			messages: [...activeThread.messages, optimistic],
			lastMessageAt: optimistic.createdAt,
			lastMessagePreview: body.slice(0, 280),
			lastMessageAuthor: "customer",
		});
		try {
			const pageContext = getChatPageContext();
			const fresh = await sendChatMessage(activeThread.id, body, {
				subjectProductId: pageContext.productId,
				subjectProductName: pageContext.productName,
			});
			lastActivityAtRef.current = Date.now();
			pollCursorRef.current = newestServerCreatedAt(fresh.messages) ?? pollCursorRef.current;
			// `fresh` is the recent page; drop the optimistic stub and merge so any
			// older messages already loaded above stay in place.
			setActiveThread((prev) => {
				const base = prev ?? fresh;
				const withoutResolvedOptimistic = base.messages.filter((m) => m.id !== optimistic.id);
				return {
					...fresh,
					messages: mergeChatMessagesById(withoutResolvedOptimistic, fresh.messages),
					hasMoreOlder: base.hasMoreOlder ?? fresh.hasMoreOlder,
				};
			});
			awaitAssistantReply(fresh.assistantPending);
			void refreshBootstrap();
		} catch (error) {
			setActiveThread((prev) =>
				prev
					? {
							...prev,
							messages: prev.messages.filter((m) => m.id !== optimistic.id),
						}
					: prev,
			);
			if (error instanceof ChatRequestError && error.code === "login_required") {
				setBootstrapError(resolvePublicErrorMessage(error));
			}
			throw error;
		}
	}

	const loadOlderMessages = useCallback(async () => {
		const thread = activeThreadRef.current;
		if (!thread?.hasMoreOlder || thread.messages.length === 0) {
			return;
		}
		const oldestId = thread.messages[0].id;
		setIsLoadingOlder(true);
		try {
			const older = await fetchOlderChatMessages(thread.id, oldestId);
			setActiveThread((prev) =>
				prev
					? {
							...prev,
							messages: mergeChatMessagesById(older.messages, prev.messages),
							hasMoreOlder: older.hasMoreOlder,
						}
					: prev,
			);
		} catch {
			// Leave the thread as-is; the scroll handler will retry on next scroll.
		} finally {
			setIsLoadingOlder(false);
		}
	}, []);

	const loginRequired =
		activeThread && settings
			? guestChatLoginRequired({
					customerId: activeThread.customerId,
					phoneNumber: activeThread.phoneNumber,
					guestMessageLimit: settings.guestMessageLimit,
					messages: activeThread.messages,
				})
			: false;

	const previewMessagesLeft =
		activeThread && isAnonymousChatPhone(activeThread.phoneNumber) && settings ? Math.max(0, settings.guestMessageLimit - countCustomerChatMessages(activeThread.messages)) : null;

	const supportLabel = customerChatSupportLabel(settings?.assistantName);
	const shellClose = layout === "page" ? undefined : onCollapse;
	const shellLayout = layout;

	if (!bootstrapLoaded) {
		return (
			<ChatShell layout={shellLayout} onClose={shellClose} title={siteName} subtitle="Connecting…">
				<div className="flex flex-1 items-center justify-center text-[length:var(--chat-font-body)] text-[var(--color-ink-500)]">Loading chat…</div>
			</ChatShell>
		);
	}

	if (!enabled) {
		return <ChatOfflineShell layout={shellLayout} onClose={shellClose} siteName={siteName} whatsappNumber={whatsappNumber} />;
	}

	return (
		<ChatShell
			layout={shellLayout}
			onClose={shellClose}
			title={settings?.assistantEnabled ? supportLabel : siteName}
			subtitle={
				isReconnecting
					? "Reconnecting…"
					: view === "thread" && activeThread?.assistantPaused
						? "Team is reviewing — you can still message us"
						: view === "thread" && activeThread
							? statusLabel(activeThread.status)
							: settings?.assistantEnabled
								? "Support chat · replies in seconds"
								: "We typically reply within an hour"
			}
		>
			{bootstrapError && (
				<div className="border-b border-[var(--color-danger-200)] bg-[var(--color-danger-50)] px-4 py-2 text-[length:var(--chat-font-small)] text-[var(--color-danger-700)]">
					{bootstrapError}
				</div>
			)}
			{view === "starting" && pendingFirstMessage && <StartingConversation message={pendingFirstMessage} />}
			{view === "compose" && (
				<ComposeConversation
					draft={composerDraft}
					onDraftChange={setComposerDraft}
					onSend={handleComposeSend}
					welcomeMessage={isSignedInCustomer ? settings?.welcomeMessageCustomer : settings?.welcomeMessageGuest}
					subjectProductName={composeSubjectName}
					signInHref={signInHref}
					isSignedInCustomer={isSignedInCustomer}
					guestMessageLimit={settings?.guestMessageLimit ?? 5}
				/>
			)}
			{view === "thread" && activeThread && (
				<ThreadConversation
					thread={activeThread}
					onSend={handleSend}
					initialDraft={composerDraft}
					onDraftConsumed={() => setComposerDraft("")}
					loginRequired={loginRequired}
					signInHref={signInHref}
					previewMessagesLeft={previewMessagesLeft}
					guestMessageLimit={settings?.guestMessageLimit ?? 5}
					welcomeMessageGuest={settings?.welcomeMessageGuest}
					welcomeMessageCustomer={settings?.welcomeMessageCustomer}
					assistantEnabled={settings?.assistantEnabled ?? false}
					hasMoreOlder={activeThread.hasMoreOlder ?? false}
					isLoadingOlder={isLoadingOlder}
					onLoadOlder={loadOlderMessages}
					isAwaitingReply={isAwaitingReply}
				/>
			)}
			<SupportHintFooter assistantEnabled={settings?.assistantEnabled ?? false} assistantPaused={view === "thread" && (activeThread?.assistantPaused ?? false)} />
		</ChatShell>
	);
}
