"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createChatTransport, mergeChatMessagesById } from "@store/shared";

import { apiFetch } from "@/lib/api";
import type { AdminInquiry, AdminInquiryStatus, AdminInquirySummary } from "@/types/models";

import { toInquirySummary } from "./inquirySummary";

const INQUIRY_POLL_FOCUSED_MS = 10_000;
const INQUIRY_POLL_BLURRED_MS = 30_000;

interface UseInquiryThreadArgs {
	inquiryId: string;
	/** True while a status / assignee / notes PATCH is in flight. */
	isSaving: boolean;
	onRead: (id: string) => void;
	onThreadUpdated: (summary: AdminInquirySummary) => void;
}

/**
 * Loads one inquiry thread and keeps it fresh: initial fetch, then visibility-
 * aware polling (skipped while the tab is hidden, immediate poll on return)
 * with a `since` cursor. Polls never clobber in-flight edits — status and
 * assignee while a save is pending, or internal notes the operator is typing.
 */
export function useInquiryThread({ inquiryId, isSaving, onRead, onThreadUpdated }: UseInquiryThreadArgs) {
	const [inquiry, setInquiry] = useState<AdminInquiry | null>(null);
	const [status, setStatus] = useState<AdminInquiryStatus>("open");
	const [assignedToUserId, setAssignedToUserId] = useState<string>("");
	const [internalNotes, setInternalNotes] = useState("");
	const [isLoading, setIsLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [reloadToken, setReloadToken] = useState(0);
	const pollCursorRef = useRef<string | null>(null);
	/** Last internal-notes value the server confirmed — local edits that differ are "dirty". */
	const savedNotesRef = useRef("");
	const isSavingRef = useRef(false);
	const onThreadUpdatedRef = useRef(onThreadUpdated);

	useEffect(() => {
		isSavingRef.current = isSaving;
		onThreadUpdatedRef.current = onThreadUpdated;
	});

	useEffect(() => {
		let cancelled = false;

		async function loadInquiry(initial: boolean) {
			// Background tab: skip the request entirely; we catch up on return.
			if (!initial && document.hidden) return;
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
					setLoadError(null);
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
				// Don't clobber in-flight edits: a status/assignee PATCH that
				// hasn't returned yet, or internal notes the operator is typing.
				if (!isSavingRef.current) {
					setStatus(detail.status);
					setAssignedToUserId(detail.assignedToUserId ?? "");
				}
				const serverNotes = detail.internalNotes ?? "";
				setInternalNotes((current) => (initial || current === savedNotesRef.current ? serverNotes : current));
				savedNotesRef.current = serverNotes;
				onThreadUpdatedRef.current(toInquirySummary(detail));

				if (detail.unreadByTeam > 0) {
					onRead(detail.id);
					apiFetch(`/api/inquiries/${detail.id}/read-receipts`, { method: "POST" }).catch(() => {
						// non-critical read receipt error
					});
					setInquiry((current) => (current ? { ...current, unreadByTeam: 0 } : current));
				}
			} catch (error) {
				if (initial && !cancelled) {
					setLoadError(error instanceof Error ? error.message : "Failed to load inquiry");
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
		const handleVisibility = () => {
			if (!document.hidden) transport.pollNow();
		};
		document.addEventListener("visibilitychange", handleVisibility);

		return () => {
			cancelled = true;
			transport.stop();
			document.removeEventListener("visibilitychange", handleVisibility);
		};
	}, [inquiryId, onRead, reloadToken]);

	const retry = useCallback(() => {
		setIsLoading(true);
		setLoadError(null);
		setReloadToken((token) => token + 1);
	}, []);

	/** Record notes the server just confirmed (so the next poll treats them as clean). */
	const markNotesSaved = useCallback((notes: string) => {
		savedNotesRef.current = notes;
		setInternalNotes(notes);
	}, []);

	return {
		inquiry,
		setInquiry,
		status,
		setStatus,
		assignedToUserId,
		setAssignedToUserId,
		internalNotes,
		setInternalNotes,
		isLoading,
		loadError,
		retry,
		markNotesSaved,
	};
}
