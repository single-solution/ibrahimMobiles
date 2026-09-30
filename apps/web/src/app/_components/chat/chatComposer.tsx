"use client";

import { useLayoutEffect, useRef } from "react";
import { Send } from "lucide-react";

import { CHAT_MESSAGE_BODY_MAX } from "@store/shared";

const CHAT_COMPOSER_FORM_CLASS = "flex items-end gap-2 border-t border-[var(--color-ink-100)] bg-[var(--color-surface)] px-3 py-2.5 max-md:gap-2.5 max-md:px-3.5 max-md:py-3";
const CHAT_COMPOSER_TEXTAREA_CLASS =
	"box-border max-h-[120px] min-h-[var(--chat-composer-control-h)] min-w-0 flex-1 resize-none rounded-[var(--radius-md)] bg-[var(--color-canvas-deep)] px-3 py-2 max-md:px-3.5 text-[length:var(--chat-font-body)] leading-normal text-[var(--color-ink-800)] placeholder:text-[var(--color-ink-500)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-500)] disabled:opacity-60";
const CHAT_COMPOSER_SEND_CLASS =
	"tap grid h-[var(--chat-composer-control-h)] w-[var(--chat-composer-control-h)] shrink-0 place-items-center self-end rounded-[var(--radius-md)] bg-[var(--color-ink-900)] text-[var(--color-on-dark)] transition-colors enabled:hover:bg-[var(--color-ink-800)] disabled:opacity-40";

const CHAT_COMPOSER_MAX_HEIGHT_PX = 120;

function isMobileChatComposerViewport(): boolean {
	if (typeof window === "undefined") {
		return false;
	}
	return window.matchMedia("(max-width: 39.999rem)").matches;
}

export interface ChatComposerProps {
	draft: string;
	onDraftChange: (value: string) => void;
	onSubmit: () => void | Promise<void>;
	sending: boolean;
	placeholder: string;
	ariaLabel: string;
}

export function ChatComposer({ draft, onDraftChange, onSubmit, sending, placeholder, ariaLabel }: ChatComposerProps) {
	const textareaRef = useRef<HTMLTextAreaElement>(null);

	useLayoutEffect(() => {
		const textarea = textareaRef.current;
		if (!textarea) {
			return;
		}
		textarea.style.height = "auto";
		textarea.style.height = `${Math.min(textarea.scrollHeight, CHAT_COMPOSER_MAX_HEIGHT_PX)}px`;
	}, [draft]);

	async function handleFormSubmit(event: React.FormEvent) {
		event.preventDefault();
		await onSubmit();
	}

	function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
		if (event.key !== "Enter") {
			return;
		}
		if (isMobileChatComposerViewport()) {
			return;
		}
		if (event.shiftKey) {
			return;
		}
		event.preventDefault();
		void onSubmit();
	}

	return (
		<form onSubmit={handleFormSubmit} className={CHAT_COMPOSER_FORM_CLASS}>
			<textarea
				ref={textareaRef}
				value={draft}
				onChange={(event) => onDraftChange(event.target.value)}
				onKeyDown={handleKeyDown}
				placeholder={placeholder}
				aria-label={ariaLabel}
				maxLength={CHAT_MESSAGE_BODY_MAX}
				rows={1}
				disabled={sending}
				className={CHAT_COMPOSER_TEXTAREA_CLASS}
			/>
			<button type="submit" aria-label="Send message" disabled={sending || draft.trim().length === 0} className={CHAT_COMPOSER_SEND_CLASS}>
				{sending ? (
					<span className="block size-3.5 max-md:size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
				) : (
					<Send className="size-3.5 max-md:size-4" strokeWidth={2.2} />
				)}
			</button>
		</form>
	);
}
