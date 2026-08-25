"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
	AlertTriangle,
	Bot,
	Check,
	CheckCheck,
	ChevronDown,
	Clock,
	FileText,
	MessageSquare,
	Paperclip,
	Phone,
	Send,
	Sparkles,
	User,
	UserCheck,
	X,
} from "lucide-react";
import { Button } from "@store/ui";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusPill } from "@/components/shared/StatusPill";
import { useToast } from "@/components/ui/Toast";
import { WorkspaceDetailHeader } from "@/components/shared/workspaceUi";
import { apiFetch } from "@/lib/api";
import { getInitials } from "@/lib/initials";
import { encodeImageVariants } from "@/components/shared/uploads/imageEncoder";
import { ALLOWED_IMAGE_MIME } from "@/lib/uploads/limits";
import {
	classNames,
	convertPipeBulletDealsToMarkdownTable,
	createChatTransport,
	formatTimeAgo,
	isInternalStorefrontPath,
	mergeChatMessagesById,
	type AssistantMuteReason,
} from "@store/shared";
import type {
	AdminInquiry,
	AdminInquiryAttachment,
	AdminInquiryMessage,
	AdminInquiryStatus,
	AdminInquirySummary,
} from "@/types/models";

import { STATUS_LABELS, STATUS_OPTIONS, STATUS_TONE } from "./inquiriesStatus";

const INQUIRY_POLL_FOCUSED_MS = 5_000;
const INQUIRY_POLL_BLURRED_MS = 30_000;

const MARKDOWN_LINK_PATTERN = /\[([^\]]+)\]\(([^)]+)\)/g;
const BARE_PATH_PATTERN = /(\/(?:[\w-]+(?:\/[\w-]+)?(?:\?[\w%&.=+-]*)?))/g;
const BOLD_PATTERN = /\*\*([^*]+)\*\*/g;
const TABLE_ROW_PATTERN = /^\|.+\|$/;
const BULLET_LINE_PATTERN = /^\s*[-*]\s+(.+)$/;

function parseMarkdownTableRow(line: string): string[] {
	return line
		.trim()
		.replace(/^\|/, "")
		.replace(/\|$/, "")
		.split("|")
		.map((cell) => cell.trim());
}

function isTableSeparatorRow(cells: string[]): boolean {
	return cells.every((cell) => /^:?-{2,}:?$/.test(cell.replace(/\s/g, "")));
}

function renderInlineSegments(text: string, keyPrefix: string): ReactNode[] {
	const segments: ReactNode[] = [];
	let tokenKey = 0;
	let cursor = 0;

	while (cursor < text.length) {
		MARKDOWN_LINK_PATTERN.lastIndex = cursor;
		BOLD_PATTERN.lastIndex = cursor;
		BARE_PATH_PATTERN.lastIndex = cursor;

		const markdownMatch = MARKDOWN_LINK_PATTERN.exec(text);
		const boldMatch = BOLD_PATTERN.exec(text);
		const bareMatch = BARE_PATH_PATTERN.exec(text);

		const markdownIndex = markdownMatch?.index ?? Number.POSITIVE_INFINITY;
		const boldIndex = boldMatch?.index ?? Number.POSITIVE_INFINITY;
		const bareIndex = bareMatch?.index ?? Number.POSITIVE_INFINITY;
		const nextIndex = Math.min(markdownIndex, boldIndex, bareIndex);

		if (nextIndex === Number.POSITIVE_INFINITY) {
			if (cursor < text.length) {
				segments.push(text.slice(cursor));
			}
			break;
		}

		if (nextIndex > cursor) {
			segments.push(text.slice(cursor, nextIndex));
		}

		if (nextIndex === markdownIndex && markdownMatch) {
			const linkPath = markdownMatch[2]?.trim() ?? "";
			segments.push(
				<a
					key={`${keyPrefix}-link-${tokenKey++}`}
					href={linkPath}
					target="_blank"
					rel="noopener noreferrer"
					className="font-medium text-[var(--color-accent-700)] underline underline-offset-2 hover:text-[var(--color-accent-800)]"
				>
					{markdownMatch[1] ?? linkPath}
				</a>,
			);
			cursor = nextIndex + markdownMatch[0].length;
			continue;
		}

		if (nextIndex === boldIndex && boldMatch) {
			segments.push(
				<strong key={`${keyPrefix}-bold-${tokenKey++}`} className="font-semibold text-[var(--color-ink-900)]">
					{boldMatch[1]}
				</strong>,
			);
			cursor = nextIndex + boldMatch[0].length;
			continue;
		}

		if (bareMatch) {
			const rawPath = bareMatch[1] ?? "";
			const cleanPath = rawPath.replace(/[.,;:)]+$/, "");
			if (isInternalStorefrontPath(cleanPath)) {
				segments.push(
					<a
						key={`${keyPrefix}-bare-${tokenKey++}`}
						href={cleanPath}
						target="_blank"
						rel="noopener noreferrer"
						className="font-medium text-[var(--color-accent-700)] underline underline-offset-2 hover:text-[var(--color-accent-800)]"
					>
						{cleanPath}
					</a>,
				);
				cursor = nextIndex + cleanPath.length;
			} else {
				segments.push(rawPath);
				cursor = nextIndex + rawPath.length;
			}
		}
	}

	return segments;
}

function ChatMarkdownTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
	return (
		<div className="my-2 overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)]">
			<table className="w-full min-w-[260px] border-collapse text-left text-xs leading-snug">
				<thead>
					<tr className="border-b border-[var(--color-ink-200)] bg-[var(--color-canvas-deep)]">
						{headers.map((header, index) => (
							<th key={`header-${index}`} className="px-2.5 py-1.5 font-semibold text-[var(--color-ink-800)]">
								{renderInlineSegments(header, `header-${index}`)}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row, rowIndex) => (
						<tr key={`row-${rowIndex}`} className="border-b border-[var(--color-ink-100)] last:border-0 even:bg-[var(--color-canvas-deep)]/40">
							{row.map((cell, cellIndex) => (
								<td key={`cell-${rowIndex}-${cellIndex}`} className="px-2.5 py-1.5 align-top text-[var(--color-ink-800)]">
									{renderInlineSegments(cell, `cell-${rowIndex}-${cellIndex}`)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function renderRichMessageBody(body: string): ReactNode {
	const normalized = convertPipeBulletDealsToMarkdownTable(body.trim());
	const lines = normalized.split(/\r?\n/);
	const elements: ReactNode[] = [];
	let index = 0;
	let blockKey = 0;

	while (index < lines.length) {
		const line = lines[index] ?? "";

		if (TABLE_ROW_PATTERN.test(line.trim())) {
			const tableLines: string[] = [];
			while (index < lines.length && TABLE_ROW_PATTERN.test((lines[index] ?? "").trim())) {
				tableLines.push((lines[index] ?? "").trim());
				index += 1;
			}

			if (tableLines.length >= 2) {
				const headerCells = parseMarkdownTableRow(tableLines[0] ?? "");
				const secondCells = parseMarkdownTableRow(tableLines[1] ?? "");
				const hasDivider = isTableSeparatorRow(secondCells);
				const dataRows = (hasDivider ? tableLines.slice(2) : tableLines.slice(1)).map(parseMarkdownTableRow);

				elements.push(<ChatMarkdownTable key={`table-${blockKey++}`} headers={headerCells} rows={dataRows} />);
				continue;
			}
		}

		if (BULLET_LINE_PATTERN.test(line)) {
			const bulletItems: string[] = [];
			while (index < lines.length && BULLET_LINE_PATTERN.test(lines[index] ?? "")) {
				const match = BULLET_LINE_PATTERN.exec(lines[index] ?? "");
				if (match?.[1]) {
					bulletItems.push(match[1]);
				}
				index += 1;
			}
			elements.push(
				<ul key={`bullets-${blockKey++}`} className="my-1.5 list-disc space-y-1 pl-4 text-xs">
					{bulletItems.map((item, itemIdx) => (
						<li key={`bullet-${itemIdx}`}>{renderInlineSegments(item, `bullet-${itemIdx}`)}</li>
					))}
				</ul>,
			);
			continue;
		}

		if (line.trim() === "---") {
			elements.push(<hr key={`divider-${blockKey++}`} className="my-2 border-[var(--color-ink-200)]" />);
			index += 1;
			continue;
		}

		if (line.trim().length > 0) {
			elements.push(
				<p key={`p-${blockKey++}`} className="leading-relaxed">
					{renderInlineSegments(line, `line-${blockKey}`)}
				</p>,
			);
		}
		index += 1;
	}

	return elements.length > 0 ? elements : body;
}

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
	const [inquiry, setInquiry] = useState<AdminInquiry | null>(null);
	const [status, setStatus] = useState<AdminInquiryStatus>("open");
	const [assignedToUserId, setAssignedToUserId] = useState<string>("");
	const [internalNotes, setInternalNotes] = useState("");
	const [isNotesOpen, setIsNotesOpen] = useState(false);
	const [reply, setReply] = useState("");
	const [isLoading, setIsLoading] = useState(true);
	const [isSaving, setIsSaving] = useState(false);
	const [isSending, setIsSending] = useState(false);
	const [isUploading, setIsUploading] = useState(false);
	const [isDeleting, setIsDeleting] = useState(false);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [isTogglingBot, setIsTogglingBot] = useState(false);
	const [isLoadingOlder, setIsLoadingOlder] = useState(false);
	const messagesContainerRef = useRef<HTMLDivElement>(null);
	const attachmentInputRef = useRef<HTMLInputElement>(null);
	const pollCursorRef = useRef<string | null>(null);
	const inquiryRef = useRef<AdminInquiry | null>(null);
	const stickToBottomRef = useRef(true);
	const olderAnchorRef = useRef<{ height: number; top: number } | null>(null);

	useEffect(() => {
		inquiryRef.current = inquiry;
	});

	function syncListSummary(detail: AdminInquiry) {
		onThreadUpdated({
			id: detail.id,
			customerId: detail.customerId,
			customerName: detail.customerName,
			phoneNumber: detail.phoneNumber,
			subjectProductId: detail.subjectProductId,
			subjectProductName: detail.subjectProductName,
			status: detail.status,
			assignedToUserId: detail.assignedToUserId,
			lastMessageAt: detail.lastMessageAt,
			lastMessagePreview: detail.lastMessagePreview,
			lastMessageAuthor: detail.lastMessageAuthor,
			unreadByCustomer: detail.unreadByCustomer,
			unreadByTeam: detail.unreadByTeam,
			escalated: detail.escalated,
			assistantPaused: detail.assistantPaused,
			assistantPauseReason: detail.assistantPauseReason,
			assistantPausedAt: detail.assistantPausedAt,
			assistantPausedByUserId: detail.assistantPausedByUserId,
			createdAt: detail.createdAt,
			updatedAt: detail.updatedAt,
		});
	}

	useEffect(() => {
		let cancelled = false;

		async function loadInquiry(initial: boolean) {
			try {
				const since = pollCursorRef.current;
				const detail = await apiFetch<AdminInquiry | undefined>(
					since ? `/api/inquiries/${inquiryId}?since=${encodeURIComponent(since)}` : `/api/inquiries/${inquiryId}`,
					since ? { headers: { "If-None-Match": `"${since}"` } } : {},
				);
				if (cancelled || detail === undefined) return;
				pollCursorRef.current = detail.lastMessageAt;
				if (initial) {
					setInquiry(detail);
					setStatus(detail.status);
					setAssignedToUserId(detail.assignedToUserId ?? "");
					setInternalNotes(detail.internalNotes ?? "");
				} else {
					setInquiry((prev) =>
						prev
							? {
									...detail,
									messages: mergeChatMessagesById(prev.messages, detail.messages),
									hasMoreOlder: prev.hasMoreOlder ?? detail.hasMoreOlder,
								}
							: detail,
					);
				}
				setStatus(detail.status);
				setAssignedToUserId(detail.assignedToUserId ?? "");
				setInternalNotes(detail.internalNotes ?? "");
				syncListSummary(detail);

				if (detail.unreadByTeam > 0) {
					onRead(detail.id);
					apiFetch(`/api/inquiries/${detail.id}/read-receipts`, { method: "POST" }).catch(() => {
						// non-critical read receipt error
					});
					setInquiry((current) => (current ? { ...current, unreadByTeam: 0 } : current));
				}
			} catch (error) {
				if (initial && !cancelled) {
					toast.danger(error instanceof Error ? error.message : "Failed to load inquiry");
				}
			} finally {
				if (initial && !cancelled) {
					setIsLoading(false);
				}
			}
		}

		pollCursorRef.current = null;
		void loadInquiry(true);

		const transport = createChatTransport({
			pollIntervalMsFocused: INQUIRY_POLL_FOCUSED_MS,
			pollIntervalMsBlurred: INQUIRY_POLL_BLURRED_MS,
			onTick: () => loadInquiry(false),
		});
		transport.start();

		return () => {
			cancelled = true;
			transport.stop();
		};
	}, [inquiryId, onRead, toast]);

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
		} catch {
			olderAnchorRef.current = null;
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

	async function handleAttachmentChange(event: React.ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		if (!file) return;
		setIsUploading(true);
		stickToBottomRef.current = true;
		try {
			const formData = new FormData();
			if (ALLOWED_IMAGE_MIME.includes(file.type as (typeof ALLOWED_IMAGE_MIME)[number])) {
				const encoded = await encodeImageVariants(file);
				formData.append("imageJson", JSON.stringify(encoded));
			} else {
				formData.append("file", file);
			}
			const updated = await apiFetch<AdminInquiry>(`/api/inquiries/${inquiryId}/attachments`, {
				method: "POST",
				body: formData,
			});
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

	if (isLoading || !inquiry) {
		return (
			<div className="flex min-h-0 flex-1 flex-col bg-[var(--color-surface)]">
				<div className="shrink-0 space-y-2 border-b border-[var(--color-ink-100)] bg-[var(--color-surface)] px-4 py-3">
					<div className="h-4 w-40 animate-pulse rounded bg-[var(--color-ink-100)]" />
					<div className="h-2.5 w-28 animate-pulse rounded bg-[var(--color-ink-100)]/70" />
				</div>
				<div className="flex-1 space-y-4 bg-[var(--color-canvas-deep)] p-4">
					{Array.from({ length: 4 }).map((_, index) => (
						<div
							key={index}
							className={classNames(
								"h-16 animate-pulse rounded-2xl bg-[var(--color-surface)] shadow-sm",
								index % 2 === 0 ? "w-[65%]" : "ml-auto w-[60%]",
							)}
						/>
					))}
				</div>
				<div className="shrink-0 border-t border-[var(--color-ink-100)] p-3">
					<div className="h-11 animate-pulse rounded-full bg-[var(--color-ink-100)]/70" />
				</div>
			</div>
		);
	}

	const isRegistered = Boolean(inquiry.customerId);

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-[var(--color-surface)]">
			{/* Top Header / Context Toolbar */}
			<div className="shrink-0 border-b border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-xs)]">
				<div className="flex items-center justify-between gap-3 px-4 py-3">
					<div className="flex min-w-0 items-center gap-3">
						<button
							type="button"
							onClick={onBack}
							className="grid size-8 shrink-0 place-items-center rounded-full text-[var(--color-ink-500)] hover:bg-[var(--color-canvas-deep)] md:hidden"
							aria-label="Back to inbox"
						>
							<X size={18} />
						</button>
						<div className="relative">
							<span className="grid size-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[var(--color-accent-100)] to-[var(--color-accent-200)] text-xs font-bold text-[var(--color-accent-900)] shadow-inner">
								{getInitials(inquiry.customerName)}
							</span>
							{isRegistered && (
								<span
									className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-[var(--color-accent-600)] text-white shadow-sm"
									title="Registered customer"
								>
									<UserCheck size={9} strokeWidth={3} />
								</span>
							)}
						</div>
						<div className="min-w-0">
							<div className="flex items-center gap-2">
								<h2 className="truncate text-sm font-semibold text-[var(--color-ink-900)]">{inquiry.customerName}</h2>
								<span
									className={classNames(
										"rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
										isRegistered ? "bg-[var(--color-accent-100)] text-[var(--color-accent-800)]" : "bg-[var(--color-ink-100)] text-[var(--color-ink-600)]",
									)}
								>
									{isRegistered ? "Customer" : "Guest"}
								</span>
							</div>
							<div className="flex items-center gap-2 text-xs text-[var(--color-ink-500)]">
								<span>{inquiry.phoneNumber}</span>
								{inquiry.subjectProductName && (
									<>
										<span>•</span>
										<span className="truncate text-[var(--color-accent-700)] font-medium">{inquiry.subjectProductName}</span>
									</>
								)}
							</div>
						</div>
					</div>

					{/* Header Actions */}
					<div className="flex items-center gap-1.5">
						{/* Status Dropdown */}
						{canManage ? (
							<div className="relative">
								<select
									aria-label="Change inquiry status"
									value={status}
									disabled={isSaving}
									onChange={(e) => void handleStatusChange(e.target.value as AdminInquiryStatus)}
									className="h-8 cursor-pointer appearance-none rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] pl-3 pr-7 text-xs font-semibold text-[var(--color-ink-800)] hover:border-[var(--color-ink-300)] focus:outline-none"
								>
									{STATUS_OPTIONS.map((opt) => (
										<option key={opt} value={opt}>
											{STATUS_LABELS[opt]}
										</option>
									))}
								</select>
								<ChevronDown size={12} className="pointer-events-none absolute right-2.5 top-2.5 text-[var(--color-ink-400)]" />
							</div>
						) : (
							<StatusPill tone={STATUS_TONE[inquiry.status]}>{STATUS_LABELS[inquiry.status]}</StatusPill>
						)}

						{/* Assignee Dropdown */}
						{canManage && teamMembers.length > 0 && (
							<div className="relative hidden sm:block">
								<select
									aria-label="Assign inquiry"
									value={assignedToUserId}
									disabled={isSaving}
									onChange={(e) => void handleAssigneeChange(e.target.value)}
									className="h-8 max-w-[140px] cursor-pointer appearance-none truncate rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] pl-3 pr-7 text-xs font-medium text-[var(--color-ink-700)] hover:border-[var(--color-ink-300)] focus:outline-none"
								>
									<option value="">Unassigned</option>
									{teamMembers.map((m) => (
										<option key={m.id} value={m.id}>
											{m.id === actorId ? `${m.name} (You)` : m.name}
										</option>
									))}
								</select>
								<ChevronDown size={12} className="pointer-events-none absolute right-2.5 top-2.5 text-[var(--color-ink-400)]" />
							</div>
						)}

						{/* Notes Button */}
						<Button
							variant={internalNotes ? "primary" : "outline"}
							size="sm"
							leadingIcon={<FileText size={12} />}
							onClick={() => setIsNotesOpen((open) => !open)}
							className="relative"
						>
							Notes
							{internalNotes && <span className="size-1.5 rounded-full bg-emerald-400" />}
						</Button>

						{/* Bot Toggle */}
						{canReply && (
							<Button
								variant={inquiry.assistantPaused ? "danger" : "outline"}
								size="sm"
								leadingIcon={<Bot size={12} />}
								onClick={() => void handleToggleBot(inquiry.assistantPaused)}
								isLoading={isTogglingBot}
								disabled={isSaving || isDeleting}
							>
								{inquiry.assistantPaused ? "Resume Bot" : "Pause Bot"}
							</Button>
						)}

						{/* Direct Phone Call */}
						<Button
							variant="outline"
							size="sm"
							leadingIcon={<Phone size={12} />}
							onClick={() => onCallTapped(inquiry.phoneNumber)}
							aria-label="Call phone"
						>
							Call
						</Button>

						{canManage && (
							<Button
								variant="danger"
								size="sm"
								onClick={() => setConfirmDelete(true)}
								disabled={isSaving || isDeleting}
							>
								Delete
							</Button>
						)}
					</div>
				</div>

				{/* Expandable Notes Panel */}
				{isNotesOpen && (
					<div className="border-t border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/60 px-4 py-3">
						<div className="flex items-center justify-between pb-1.5">
							<span className="text-xs font-semibold text-[var(--color-ink-800)] flex items-center gap-1.5">
								<FileText size={13} className="text-[var(--color-accent-700)]" />
								Team Internal Notes (Customer cannot see this)
							</span>
							<button
								type="button"
								onClick={() => setIsNotesOpen(false)}
								className="text-[var(--color-ink-400)] hover:text-[var(--color-ink-700)]"
							>
								<X size={14} />
							</button>
						</div>
						<textarea
							rows={3}
							value={internalNotes}
							onChange={(e) => setInternalNotes(e.target.value)}
							placeholder="Add private context, customer preferences, or deal notes..."
							className="w-full rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-2.5 text-xs text-[var(--color-ink-900)] placeholder:text-[var(--color-ink-400)] focus:border-[var(--color-accent-600)] focus:outline-none"
						/>
						<div className="mt-2 flex justify-end gap-2">
							<Button size="sm" variant="outline" onClick={() => setIsNotesOpen(false)}>
								Cancel
							</Button>
							<Button size="sm" variant="primary" onClick={handleSaveNotes} isLoading={isSaving}>
								Save Notes
							</Button>
						</div>
					</div>
				)}

				{/* Bot Paused / Escalated Alert Banner */}
				{inquiry.assistantPaused && (
					<div
						className={classNames(
							"flex items-center justify-between gap-3 border-t px-4 py-2 text-xs",
							inquiry.assistantPauseReason === "manual"
								? "border-[var(--color-warn-200)] bg-[var(--color-warn-50)] text-[var(--color-warn-900)]"
								: "border-rose-200 bg-rose-50 text-rose-900",
						)}
					>
						<div className="flex items-center gap-2">
							<AlertTriangle size={14} className="shrink-0 text-rose-600" />
							<span>
								<strong>{inquiry.assistantPauseReason === "manual" ? "AI Bot is paused manually." : "Customer requested human support (Escalated)."}</strong>{" "}
								{inquiry.assistantPauseReason === "manual"
									? "Automated replies are off."
									: "The AI flagged this conversation for a team member to step in."}
							</span>
						</div>
						{canReply && (
							<button
								type="button"
								onClick={() => void handleToggleBot(true)}
								className="shrink-0 font-semibold underline hover:opacity-80"
							>
								Resume AI
							</button>
						)}
					</div>
				)}
			</div>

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
			<div
				ref={messagesContainerRef}
				onScroll={handleMessagesScroll}
				className="min-h-0 flex-1 space-y-3.5 overflow-y-auto bg-[var(--color-canvas-deep)]/40 p-4 md:p-6"
			>
				{(inquiry.hasMoreOlder || isLoadingOlder) && (
					<div className="flex justify-center py-1">
						<span
							aria-label="Loading earlier messages"
							className={classNames(
								"block size-4 rounded-full border-2 border-[var(--color-ink-300)] border-r-transparent",
								isLoadingOlder ? "animate-spin" : "opacity-0",
							)}
						/>
					</div>
				)}

				{inquiry.messages.length === 0 ? (
					<div className="flex h-full flex-col items-center justify-center text-center p-6">
						<div className="grid size-12 place-items-center rounded-2xl bg-[var(--color-accent-100)] text-[var(--color-accent-800)] mb-3">
							<MessageSquare size={20} />
						</div>
						<h3 className="text-sm font-semibold text-[var(--color-ink-900)]">No messages yet</h3>
						<p className="mt-1 text-xs text-[var(--color-ink-500)] max-w-xs">
							Waiting for the customer to start the chat from the website widget.
						</p>
					</div>
				) : (
					inquiry.messages.map((message) => (
						<InquiryMessageRow key={message.id} message={message} />
					))
				)}
			</div>

			{/* Bottom Message Composer */}
			{canReply ? (
				<div className="shrink-0 border-t border-[var(--color-ink-100)] bg-[var(--color-surface)] p-3 md:p-4">
					<div className="relative flex items-end gap-2 rounded-2xl border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-2 shadow-sm focus-within:border-[var(--color-accent-600)] focus-within:ring-2 focus-within:ring-[var(--color-accent-600)]/15">
						<input
							ref={attachmentInputRef}
							type="file"
							accept="image/jpeg,image/png,image/webp,application/pdf,text/plain"
							hidden
							onChange={handleAttachmentChange}
						/>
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
							onChange={(event) => setReply(event.target.value)}
							rows={1}
							maxLength={4_000}
							placeholder="Type a message to customer… (Enter to send, Shift+Enter for newline)"
							disabled={isUploading}
							onKeyDown={(event) => {
								if (event.key === "Enter" && !event.shiftKey) {
									event.preventDefault();
									void handleSendReply();
								}
							}}
							className="max-h-32 min-h-[38px] flex-1 resize-none bg-transparent px-1 py-2 text-sm text-[var(--color-ink-900)] placeholder:text-[var(--color-ink-400)] focus:outline-none"
						/>
						<Button
							type="button"
							variant="primary"
							size="sm"
							onClick={handleSendReply}
							disabled={reply.trim().length === 0 || isUploading}
							isLoading={isSending}
							leadingIcon={<Send size={13} />}
							className="shrink-0 rounded-xl px-4"
						>
							Send
						</Button>
					</div>
					<div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-[var(--color-ink-400)]">
						<span>Replying as <strong className="font-medium text-[var(--color-ink-700)]">{actorName}</strong></span>
						<span>Markdown tables & links supported</span>
					</div>
				</div>
			) : (
				<div className="shrink-0 border-t border-[var(--color-ink-100)] bg-[var(--color-surface-muted)] px-4 py-3 text-xs text-[var(--color-ink-600)] text-center">
					Read-only mode — you do not have permission to reply to customer inquiries.
				</div>
			)}
		</div>
	);
}

function InquiryAttachmentChip({ attachment }: { attachment: AdminInquiryAttachment }) {
	if (attachment.kind === "image") {
		const thumb = attachment.image.variants.thumb || attachment.image.variants.card;
		const full = attachment.image.variants.full || attachment.image.variants.detail;
		return (
			<a
				href={full}
				target="_blank"
				rel="noopener noreferrer"
				className="block max-w-[280px] overflow-hidden rounded-xl border border-[var(--color-ink-200)] shadow-sm hover:opacity-95"
			>
				<Image
					src={thumb}
					width={280}
					height={280}
					alt={attachment.image.alt ?? "Attached image"}
					placeholder={attachment.image.blurDataURL ? "blur" : undefined}
					blurDataURL={attachment.image.blurDataURL ?? undefined}
					className="block h-auto w-full object-cover"
					unoptimized
				/>
			</a>
		);
	}
	const sizeKb = Math.max(1, Math.round(attachment.sizeBytes / 1024));
	return (
		<a
			href={attachment.url}
			target="_blank"
			rel="noopener noreferrer"
			className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-[var(--color-ink-900)] shadow-sm hover:bg-[var(--color-accent-50)]"
		>
			<Paperclip size={13} className="text-[var(--color-accent-700)]" />
			<span className="max-w-[200px] truncate">{attachment.filename}</span>
			<span className="text-[10px] text-[var(--color-ink-400)]">({sizeKb} KB)</span>
		</a>
	);
}

function InquiryMessageRow({ message }: { message: AdminInquiryMessage }) {
	const isAgent = message.author === "agent";
	const isAssistant = message.author === "assistant";
	const isCustomer = message.author === "customer";
	const attachments = message.attachments ?? [];

	const formattedTime = new Date(message.createdAt).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});

	if (isCustomer) {
		return (
			<div className="flex items-start gap-2.5 max-w-[85%] md:max-w-[75%]">
				<div className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--color-ink-200)] text-[10px] font-bold text-[var(--color-ink-700)] shadow-sm">
					{getInitials(message.authorName ?? "Customer")}
				</div>
				<div className="space-y-1">
					<div className="flex items-center gap-1.5 text-[11px]">
						<span className="font-semibold text-[var(--color-ink-800)]">{message.authorName ?? "Customer"}</span>
						<span className="text-[var(--color-ink-400)]">{formattedTime}</span>
					</div>
					<div className="rounded-2xl rounded-tl-sm border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-3.5 text-xs text-[var(--color-ink-900)] shadow-sm">
						{attachments.length > 0 && (
							<div className="mb-2 flex flex-col gap-1.5">
								{attachments.map((att, idx) => (
									<InquiryAttachmentChip key={`${message.id}-att-${idx}`} attachment={att} />
								))}
							</div>
						)}
						<div className="space-y-1 leading-relaxed">
							{renderRichMessageBody(message.body)}
						</div>
					</div>
				</div>
			</div>
		);
	}

	if (isAssistant) {
		return (
			<div className="flex items-start gap-2.5 max-w-[85%] md:max-w-[75%] ml-auto flex-row-reverse">
				<div className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
					<Sparkles size={14} />
				</div>
				<div className="space-y-1 text-right">
					<div className="flex items-center justify-end gap-1.5 text-[11px]">
						<span className="text-[var(--color-ink-400)]">{formattedTime}</span>
						<span className="font-semibold text-emerald-800">AI Assistant</span>
					</div>
					<div className="text-left rounded-2xl rounded-tr-sm border border-emerald-200 bg-gradient-to-br from-emerald-50/80 via-teal-50/40 to-[var(--color-surface)] p-3.5 text-xs text-[var(--color-ink-900)] shadow-sm">
						{attachments.length > 0 && (
							<div className="mb-2 flex flex-col gap-1.5">
								{attachments.map((att, idx) => (
									<InquiryAttachmentChip key={`${message.id}-att-${idx}`} attachment={att} />
								))}
							</div>
						)}
						<div className="space-y-1 leading-relaxed">
							{renderRichMessageBody(message.body)}
						</div>
					</div>
				</div>
			</div>
		);
	}

	// Agent reply
	return (
		<div className="flex items-start gap-2.5 max-w-[85%] md:max-w-[75%] ml-auto flex-row-reverse">
			<div className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--color-ink-900)] text-white text-[10px] font-bold shadow-sm">
				{getInitials(message.authorName ?? "Agent")}
			</div>
			<div className="space-y-1 text-right">
				<div className="flex items-center justify-end gap-1.5 text-[11px]">
					<span className="text-[var(--color-ink-400)]">{formattedTime}</span>
					<span className="font-semibold text-[var(--color-ink-900)]">{message.authorName ?? "Team Agent"}</span>
				</div>
				<div className="text-left rounded-2xl rounded-tr-sm bg-[var(--color-ink-900)] p-3.5 text-xs text-white shadow-md">
					{attachments.length > 0 && (
						<div className="mb-2 flex flex-col gap-1.5">
							{attachments.map((att, idx) => (
								<InquiryAttachmentChip key={`${message.id}-att-${idx}`} attachment={att} />
							))}
						</div>
					)}
					<div className="space-y-1 leading-relaxed text-white/95">
						{renderRichMessageBody(message.body)}
					</div>
				</div>
			</div>
		</div>
	);
}
