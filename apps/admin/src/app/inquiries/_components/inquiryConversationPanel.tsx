"use client";

import { useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { MessageSquare } from "lucide-react";
import { classNames, mergeChatMessagesById } from "@store/shared";

import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import type { AdminInquiry, AdminInquiryStatus, AdminInquirySummary } from "@/types/models";

import { STATUS_LABELS } from "./inquiriesStatus";
import { uploadInquiryAttachment } from "./inquiryAttachmentUpload";
import { toInquirySummary } from "./inquirySummary";
import { InquiryComposer } from "./InquiryComposer";
import { InquiryMessageRow } from "./InquiryMessageRow";
import { InquiryPanelLoadError, InquiryPanelSkeleton } from "./InquiryPanelStates";
import { InquiryThreadHeader } from "./InquiryThreadHeader";
import { useInquiryThread } from "./useInquiryThread";

interface InquiryConversationPanelProps {
	inquiryId: string;
	actorId: string;
	actorName: string;
	canReply: boolean;
	canManage: boolean;
	teamMembers: Array<{ id: string; name: string }>;
	assigneeLabel: (userId?: string) => string;
	onBack: () => void;
	onRead: (id: string) => void;
	onThreadUpdated: (summary: AdminInquirySummary) => void;
	onDeleted: () => void;
	onCallTapped: (phoneNumber: string) => void;
}

export function InquiryConversationPanel({
	inquiryId,
	actorId,
	actorName,
	canReply,
	canManage,
	teamMembers,
	assigneeLabel,
	onBack,
	onRead,
	onThreadUpdated,
	onDeleted,
	onCallTapped,
}: InquiryConversationPanelProps) {
	const toast = useToast();
	const [isNotesOpen, setIsNotesOpen] = useState(false);
	const [reply, setReply] = useState("");
	const [isSaving, setIsSaving] = useState(false);
	const [isSending, setIsSending] = useState(false);
	const [isUploading, setIsUploading] = useState(false);
	const [isDeleting, setIsDeleting] = useState(false);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [isTogglingBot, setIsTogglingBot] = useState(false);
	const [isLoadingOlder, setIsLoadingOlder] = useState(false);
	const messagesContainerRef = useRef<HTMLDivElement>(null);
	const attachmentInputRef = useRef<HTMLInputElement>(null);
	const stickToBottomRef = useRef(true);
	const olderAnchorRef = useRef<{ height: number; top: number } | null>(null);

	const { inquiry, setInquiry, status, setStatus, assignedToUserId, setAssignedToUserId, internalNotes, setInternalNotes, isLoading, loadError, retry, markNotesSaved } =
		useInquiryThread({ inquiryId, isSaving, onRead, onThreadUpdated });

	function syncListSummary(detail: AdminInquiry) {
		onThreadUpdated(toInquirySummary(detail));
	}

	useLayoutEffect(() => {
		const container = messagesContainerRef.current;
		if (!container) return;
		if (olderAnchorRef.current) {
			const delta = container.scrollHeight - olderAnchorRef.current.height;
			container.scrollTop = olderAnchorRef.current.top + delta;
			olderAnchorRef.current = null;
			return;
		}
		if (stickToBottomRef.current) {
			container.scrollTop = container.scrollHeight;
		}
	}, [inquiry?.messages]);

	function handleMessagesScroll() {
		const container = messagesContainerRef.current;
		if (!container) return;
		const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
		stickToBottomRef.current = distanceFromBottom < 80;

		if (container.scrollTop < 40 && inquiry?.hasMoreOlder && !isLoadingOlder) {
			void loadOlderMessages();
		}
	}

	async function loadOlderMessages() {
		if (!inquiry || isLoadingOlder || !inquiry.messages[0]) return;
		const container = messagesContainerRef.current;
		if (container) {
			olderAnchorRef.current = { height: container.scrollHeight, top: container.scrollTop };
		}
		setIsLoadingOlder(true);
		try {
			const oldestMessage = inquiry.messages[0];
			const data = await apiFetch<AdminInquiry>(`/api/inquiries/${inquiryId}?before=${encodeURIComponent(oldestMessage.createdAt)}`);
			setInquiry((prev) => {
				if (!prev) return data;
				return {
					...prev,
					messages: mergeChatMessagesById(data.messages, prev.messages),
					hasMoreOlder: data.hasMoreOlder,
				};
			});
		} catch (error) {
			olderAnchorRef.current = null;
			toast.danger(error instanceof Error ? error.message : "Failed to load older messages");
		} finally {
			setIsLoadingOlder(false);
		}
	}

	async function handleStatusChange(nextStatus: AdminInquiryStatus) {
		if (!inquiry || isSaving) return;
		setStatus(nextStatus);
		setIsSaving(true);
		try {
			const updated = await apiFetch<AdminInquiry>(`/api/inquiries/${inquiryId}`, {
				method: "PATCH",
				body: JSON.stringify({ status: nextStatus, assignedToUserId, internalNotes }),
			});
			setInquiry(updated);
			syncListSummary(updated);
			toast.success(`Status updated to ${STATUS_LABELS[nextStatus]}`);
		} catch (error) {
			setStatus(inquiry.status);
			toast.danger(error instanceof Error ? error.message : "Failed to update status");
		} finally {
			setIsSaving(false);
		}
	}

	async function handleAssigneeChange(nextUserId: string) {
		if (!inquiry || isSaving) return;
		setAssignedToUserId(nextUserId);
		setIsSaving(true);
		try {
			const updated = await apiFetch<AdminInquiry>(`/api/inquiries/${inquiryId}`, {
				method: "PATCH",
				body: JSON.stringify({ status, assignedToUserId: nextUserId || null, internalNotes }),
			});
			setInquiry(updated);
			syncListSummary(updated);
			toast.success("Assignee updated");
		} catch (error) {
			setAssignedToUserId(inquiry.assignedToUserId ?? "");
			toast.danger(error instanceof Error ? error.message : "Failed to update assignee");
		} finally {
			setIsSaving(false);
		}
	}

	async function handleSaveNotes() {
		if (!inquiry || isSaving) return;
		setIsSaving(true);
		try {
			const updated = await apiFetch<AdminInquiry>(`/api/inquiries/${inquiryId}`, {
				method: "PATCH",
				body: JSON.stringify({ status, assignedToUserId: assignedToUserId || null, internalNotes }),
			});
			setInquiry(updated);
			syncListSummary(updated);
			markNotesSaved(updated.internalNotes ?? "");
			setIsNotesOpen(false);
			toast.success("Internal notes saved");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to save internal notes");
		} finally {
			setIsSaving(false);
		}
	}

	async function handleSendReply() {
		const text = reply.trim();
		if (!text || isSending) return;
		setIsSending(true);
		stickToBottomRef.current = true;
		try {
			const updated = await apiFetch<AdminInquiry>(`/api/inquiries/${inquiryId}/messages`, {
				method: "POST",
				body: JSON.stringify({ body: text }),
			});
			setReply("");
			setInquiry((prev) =>
				prev
					? {
							...updated,
							messages: mergeChatMessagesById(prev.messages, updated.messages),
							hasMoreOlder: prev.hasMoreOlder ?? updated.hasMoreOlder,
						}
					: updated,
			);
			syncListSummary(updated);
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to send message");
		} finally {
			setIsSending(false);
		}
	}

	async function handleAttachmentChange(event: ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		if (!file) return;
		setIsUploading(true);
		stickToBottomRef.current = true;
		try {
			const updated = await uploadInquiryAttachment(inquiryId, file);
			setInquiry((prev) =>
				prev
					? {
							...updated,
							messages: mergeChatMessagesById(prev.messages, updated.messages),
							hasMoreOlder: prev.hasMoreOlder ?? updated.hasMoreOlder,
						}
					: updated,
			);
			syncListSummary(updated);
			toast.success("Attachment sent");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to send attachment");
		} finally {
			setIsUploading(false);
			if (attachmentInputRef.current) attachmentInputRef.current.value = "";
		}
	}

	async function handleToggleBot(currentlyPaused: boolean) {
		setIsTogglingBot(true);
		try {
			const updated = await apiFetch<AdminInquiry>(`/api/inquiries/${inquiryId}/assistant`, {
				method: "POST",
				body: JSON.stringify({ action: currentlyPaused ? "resume" : "pause" }),
			});
			setInquiry((prev) => (prev ? { ...prev, ...updated } : updated));
			syncListSummary(updated);
			toast.success(currentlyPaused ? "AI Assistant resumed" : "AI Assistant paused");
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to update AI status");
		} finally {
			setIsTogglingBot(false);
		}
	}

	async function handleDelete() {
		if (!inquiry) return;
		setIsDeleting(true);
		try {
			await apiFetch(`/api/inquiries/${inquiryId}`, { method: "DELETE" });
			toast.success("Inquiry deleted");
			onDeleted();
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to delete inquiry");
			setIsDeleting(false);
		}
	}

	if (loadError && !inquiry) {
		return <InquiryPanelLoadError message={loadError} onBack={onBack} onRetry={retry} />;
	}

	if (isLoading || !inquiry) {
		return <InquiryPanelSkeleton />;
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-[var(--color-surface)]">
			<InquiryThreadHeader
				inquiry={inquiry}
				actorId={actorId}
				canReply={canReply}
				canManage={canManage}
				teamMembers={teamMembers}
				status={status}
				assignedToUserId={assignedToUserId}
				internalNotes={internalNotes}
				isNotesOpen={isNotesOpen}
				isSaving={isSaving}
				isDeleting={isDeleting}
				isTogglingBot={isTogglingBot}
				onBack={onBack}
				onStatusChange={(next) => void handleStatusChange(next)}
				onAssigneeChange={(next) => void handleAssigneeChange(next)}
				onToggleNotes={() => setIsNotesOpen((open) => !open)}
				onCloseNotes={() => setIsNotesOpen(false)}
				onInternalNotesChange={setInternalNotes}
				onSaveNotes={() => void handleSaveNotes()}
				onToggleBot={(currentlyPaused) => void handleToggleBot(currentlyPaused)}
				onCallTapped={onCallTapped}
				onRequestDelete={() => setConfirmDelete(true)}
			/>

			<ConfirmDialog
				isOpen={confirmDelete}
				title="Delete inquiry?"
				message={
					<>
						Delete conversation with <strong>{inquiry.customerName}</strong>? All message history will be permanently erased.
					</>
				}
				tone="danger"
				confirmLabel="Delete inquiry"
				onConfirm={() => {
					setConfirmDelete(false);
					void handleDelete();
				}}
				onCancel={() => setConfirmDelete(false)}
			/>

			{/* Chat Messages Container — Styled to match the Storefront Live Chat Widget */}
			<div ref={messagesContainerRef} onScroll={handleMessagesScroll} className="min-h-0 flex-1 space-y-3.5 overflow-y-auto bg-[var(--color-canvas-deep)]/40 p-4 md:p-6">
				{(inquiry.hasMoreOlder || isLoadingOlder) && (
					<div className="flex justify-center py-1">
						<span
							aria-label="Loading earlier messages"
							className={classNames("block size-4 rounded-full border-2 border-[var(--color-ink-300)] border-r-transparent", isLoadingOlder ? "animate-spin" : "opacity-0")}
						/>
					</div>
				)}

				{inquiry.messages.length === 0 ? (
					<div className="flex h-full flex-col items-center justify-center text-center p-6">
						<div className="grid size-12 place-items-center rounded-2xl bg-[var(--color-accent-100)] text-[var(--color-accent-800)] mb-3">
							<MessageSquare size={20} />
						</div>
						<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">No messages yet</h3>
						<p className="mt-1 text-xs text-[var(--color-ink-500)] max-w-xs">Waiting for the customer to start the chat from the website widget.</p>
					</div>
				) : (
					inquiry.messages.map((message) => <InquiryMessageRow key={message.id} message={message} />)
				)}
			</div>

			<InquiryComposer
				canReply={canReply}
				actorName={actorName}
				reply={reply}
				isSending={isSending}
				isUploading={isUploading}
				attachmentInputRef={attachmentInputRef}
				onReplyChange={setReply}
				onSend={() => void handleSendReply()}
				onAttachmentChange={(event) => void handleAttachmentChange(event)}
			/>
		</div>
	);
}
