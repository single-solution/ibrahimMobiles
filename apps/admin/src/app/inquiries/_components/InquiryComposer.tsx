"use client";

import type { ChangeEvent, RefObject } from "react";
import { Paperclip, Send } from "lucide-react";
import { Button } from "@store/ui";

interface InquiryComposerProps {
	canReply: boolean;
	actorName: string;
	reply: string;
	isSending: boolean;
	isUploading: boolean;
	attachmentInputRef: RefObject<HTMLInputElement | null>;
	onReplyChange: (value: string) => void;
	onSend: () => void;
	onAttachmentChange: (event: ChangeEvent<HTMLInputElement>) => void;
}

/** Reply box (text + attachment) or the read-only notice. */
export function InquiryComposer({ canReply, actorName, reply, isSending, isUploading, attachmentInputRef, onReplyChange, onSend, onAttachmentChange }: InquiryComposerProps) {
	if (!canReply) {
		return (
			<div className="shrink-0 border-t border-[var(--color-ink-100)] bg-[var(--color-surface-muted)] px-4 py-3 text-xs text-[var(--color-ink-600)] text-center">
				Read-only mode — you do not have permission to reply to customer inquiries.
			</div>
		);
	}
	return (
		<div className="shrink-0 border-t border-[var(--color-ink-100)] bg-[var(--color-surface)] p-3 md:p-4">
			<div className="relative flex items-end gap-2 rounded-2xl border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-2 shadow-sm focus-within:border-[var(--color-accent-600)] focus-within:ring-2 focus-within:ring-[var(--color-accent-600)]/15">
				<input ref={attachmentInputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain" hidden onChange={onAttachmentChange} />
				<button
					type="button"
					aria-label="Attach file or photo"
					disabled={isUploading || isSending}
					onClick={() => attachmentInputRef.current?.click()}
					className="grid size-9 shrink-0 place-items-center rounded-xl text-[var(--color-ink-500)] hover:bg-[var(--color-canvas-deep)] hover:text-[var(--color-ink-800)] disabled:opacity-40"
					title="Attach image or PDF"
				>
					<Paperclip size={18} />
				</button>
				<textarea
					value={reply}
					onChange={(event) => onReplyChange(event.target.value)}
					rows={1}
					maxLength={4_000}
					placeholder="Type a message to customer… (Enter to send, Shift+Enter for newline)"
					disabled={isUploading}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.shiftKey) {
							event.preventDefault();
							onSend();
						}
					}}
					className="max-h-32 min-h-[38px] flex-1 resize-none bg-transparent px-1 py-2 text-sm text-[var(--color-ink-900)] placeholder:text-[var(--color-ink-400)] focus:outline-none"
				/>
				<Button
					type="button"
					variant="primary"
					size="sm"
					onClick={onSend}
					disabled={reply.trim().length === 0 || isUploading}
					isLoading={isSending}
					leadingIcon={<Send size={13} />}
					className="shrink-0 rounded-xl px-4"
				>
					Send
				</Button>
			</div>
			<div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-[var(--color-ink-400)]">
				<span>
					Replying as <strong className="font-medium text-[var(--color-ink-700)]">{actorName}</strong>
				</span>
				<span>Markdown tables & links supported</span>
			</div>
		</div>
	);
}
