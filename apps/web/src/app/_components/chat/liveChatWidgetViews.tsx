"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MessageSquare, X } from "lucide-react";

import { buildWhatsAppLink, type ChatMessage, type ChatThread } from "@store/shared";

import { ChatMessageBubble, ChatTypingIndicator, chatWelcomeMessage } from "@/app/_components/chat/chatMessageUi";
import { useFocusTrap } from "@/lib/a11y/useFocusTrap";

import { ChatComposer } from "./chatComposer";

/* Thread view (paced bot replies, history paging, login gate) lives in
   `chatThreadConversation.tsx`; the shared composer in `chatComposer.tsx`. */
export { ThreadConversation } from "./chatThreadConversation";

/**
 * First-message bridge: shows the customer's just-sent bubble while the thread
 * is created in the background, so sending the very first message never feels
 * frozen behind a blank "Starting chat…" screen. The typing indicator only
 * appears when the AI assistant is on (it answers in seconds); a human can't
 * reply instantly, so faking "typing…" for human-only chat is misleading.
 */
export function StartingConversation({ message }: { message: ChatMessage }) {
	return (
		<div className="flex-1 space-y-3 overflow-y-auto bg-[var(--color-canvas-deep)] px-3 py-3">
			<ChatMessageBubble message={message} />
			<ChatTypingIndicator label="Connecting you with someone..." />
		</div>
	);
}

export function statusLabel(status: ChatThread["status"]): string {
	switch (status) {
		case "open":
			return "Open — we'll reply soon";
		case "awaiting-customer":
			return "Waiting on you";
		case "resolved":
			return "Resolved · message us anytime to reopen";
	}
}

interface ChatShellProps {
	title: string;
	subtitle: string;
	onClose?: () => void;
	onBack?: () => void;
	layout?: "popover" | "page";
	children: React.ReactNode;
}

export function ChatShell({ title, subtitle, onClose, onBack, layout = "popover", children }: ChatShellProps) {
	const dialogRef = useRef<HTMLDivElement | null>(null);
	const isPopover = layout === "popover";
	// Popover is modal: keep Tab inside it and restore focus to the launcher on close.
	useFocusTrap(dialogRef, isPopover);
	return (
		<div
			ref={dialogRef}
			role="dialog"
			aria-modal={isPopover ? true : undefined}
			aria-label={`Chat with ${title}`}
			/* Anchored popover on every breakpoint — the widget appears to
         "lift" out of the floating FAB rather than take over the screen.
         Desktop width uses --desktop-chat-sheet-w; mobile fills the sheet
         inset between header and tab bar. */
			className="chat-widget flex h-full w-full flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-lg)] md:rounded-[var(--radius-lg)]"
		>
			<header className="flex items-center gap-3 border-b border-[var(--color-accent-200)] bg-[var(--color-accent-50)] px-3 py-3 text-[var(--color-ink-900)]">
				{onBack ? (
					<button
						type="button"
						aria-label="Back to thread list"
						onClick={onBack}
						className="tap -my-1 grid size-11 shrink-0 place-items-center rounded-[var(--radius-md)] text-[var(--color-ink-700)] hover:bg-[var(--color-ink-900)]/10 hover:text-[var(--color-ink-900)]"
					>
						<ArrowLeft size={16} />
					</button>
				) : (
					<span className="grid size-10 place-items-center rounded-full bg-[var(--color-ink-900)] text-base font-semibold text-[var(--color-accent-500)]">
						<MessageSquare size={16} />
					</span>
				)}
				<div className="min-w-0 flex-1">
					<p className="text-[length:var(--chat-font-body)] font-semibold leading-tight">{title}</p>
					<p className="truncate text-[length:var(--chat-font-small)] leading-tight text-[var(--color-ink-700)]">{subtitle}</p>
				</div>
				{onClose && (
					<button
						type="button"
						aria-label="Close chat"
						onClick={onClose}
						className="tap max-md:hidden -my-1 grid size-11 place-items-center rounded-[var(--radius-md)] text-[var(--color-ink-700)] hover:bg-[var(--color-ink-900)]/10 hover:text-[var(--color-ink-900)]"
					>
						<X size={16} />
					</button>
				)}
			</header>
			{children}
		</div>
	);
}

interface ComposeConversationProps {
	draft: string;
	onDraftChange: (value: string) => void;
	onSend: (body: string) => Promise<void>;
	welcomeMessage?: string;
	subjectProductName?: string;
	signInHref: string;
	isSignedInCustomer: boolean;
	guestMessageLimit: number;
}

export function ComposeConversation({
	draft,
	onDraftChange,
	onSend,
	welcomeMessage,
	subjectProductName,
	signInHref,
	isSignedInCustomer,
	guestMessageLimit,
}: ComposeConversationProps) {
	const [sending, setSending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function sendDraft() {
		if (draft.trim().length === 0 || sending) {
			return;
		}
		const body = draft.trim();
		setSending(true);
		setError(null);
		onDraftChange("");
		try {
			await onSend(body);
		} catch (err) {
			onDraftChange(body);
			setError(err instanceof Error ? err.message : "Send failed.");
		} finally {
			setSending(false);
		}
	}

	return (
		<>
			<div className="flex-1 space-y-3 overflow-y-auto bg-[var(--color-canvas-deep)] px-3 py-3">
				<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-4 py-3.5 text-[length:var(--chat-font-body)] leading-relaxed text-[var(--color-ink-600)] shadow-[var(--shadow-sm)]">
					{welcomeMessage ??
						chatWelcomeMessage({
							audience: isSignedInCustomer ? "customer" : "guest",
							guestMessageLimit,
						})}
					{subjectProductName ? <p className="mt-2 font-semibold text-[var(--color-ink-800)]">About: {subjectProductName}</p> : null}
				</div>
			</div>
			{error ? (
				<div className="border-t border-[var(--color-danger-200)] bg-[var(--color-danger-50)] px-3 py-1.5 text-[length:var(--chat-font-small)] text-[var(--color-danger-700)]">
					{error}
				</div>
			) : null}
			{!isSignedInCustomer ? (
				<p className="border-t border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)] px-3 py-1.5 text-center text-[length:var(--chat-font-small)] text-[var(--color-ink-500)]">
					Guest preview —{" "}
					<Link href={signInHref} className="font-semibold text-[var(--color-accent-700)] underline">
						sign in
					</Link>{" "}
					after a few messages to continue.
				</p>
			) : null}
			<ChatComposer draft={draft} onDraftChange={onDraftChange} onSubmit={sendDraft} sending={sending} placeholder="Type your first message" ariaLabel="Type your first message" />
		</>
	);
}

interface SupportHintFooterProps {
	assistantEnabled: boolean;
	assistantPaused?: boolean;
}

export function SupportHintFooter({ assistantEnabled, assistantPaused = false }: SupportHintFooterProps) {
	return (
		<p className="mx-auto border-t border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)] px-4 py-2.5 text-center text-[length:var(--chat-font-small)] leading-relaxed text-[var(--color-ink-600)]">
			<span className="mx-auto block max-w-prose">
				{assistantPaused
					? "Leave your message below — a teammate will read this chat and reply here."
					: assistantEnabled
						? 'Need to speak with our team? Type "speak to someone" and we will join this chat.'
						: "A teammate will reply here as soon as possible."}
			</span>
		</p>
	);
}

/** Admin switched chat off — point the visitor at WhatsApp instead. */
export function ChatOfflineShell({ layout, onClose, siteName, whatsappNumber }: { layout: "popover" | "page"; onClose?: () => void; siteName: string; whatsappNumber: string }) {
	return (
		<ChatShell layout={layout} onClose={onClose} title={siteName} subtitle="Chat is offline">
			<div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-[length:var(--chat-font-body)] text-[var(--color-ink-500)]">
				<p className="max-w-prose">Chat is currently disabled. Please reach us on WhatsApp.</p>
				<a
					href={buildWhatsAppLink("Salam!", whatsappNumber)}
					target="_blank"
					rel="noopener noreferrer"
					className="rounded-[var(--radius-md)] bg-[var(--color-accent-500)] px-3 py-1.5 text-[length:var(--chat-font-body)] font-semibold text-[var(--color-ink-900)] hover:bg-[var(--color-accent-600)]"
				>
					Open WhatsApp
				</a>
			</div>
		</ChatShell>
	);
}
