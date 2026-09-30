"use client";

import { AlertTriangle, Bot, ChevronDown, FileText, Phone, UserCheck, X } from "lucide-react";
import { Button } from "@store/ui";
import { classNames } from "@store/shared";

import { StatusPill } from "@/components/shared/StatusPill";
import { getInitials } from "@/lib/initials";
import type { AdminInquiry, AdminInquiryStatus } from "@/types/models";

import { STATUS_LABELS, STATUS_OPTIONS, STATUS_TONE } from "./inquiriesStatus";

interface InquiryThreadHeaderProps {
	inquiry: AdminInquiry;
	actorId: string;
	canReply: boolean;
	canManage: boolean;
	teamMembers: Array<{ id: string; name: string }>;
	status: AdminInquiryStatus;
	assignedToUserId: string;
	internalNotes: string;
	isNotesOpen: boolean;
	isSaving: boolean;
	isDeleting: boolean;
	isTogglingBot: boolean;
	onBack: () => void;
	onStatusChange: (status: AdminInquiryStatus) => void;
	onAssigneeChange: (userId: string) => void;
	onToggleNotes: () => void;
	onCloseNotes: () => void;
	onInternalNotesChange: (value: string) => void;
	onSaveNotes: () => void;
	onToggleBot: (currentlyPaused: boolean) => void;
	onCallTapped: (phoneNumber: string) => void;
	onRequestDelete: () => void;
}

/** Thread toolbar: customer identity, status / assignee, notes, bot toggle, call, delete + banners. */
export function InquiryThreadHeader({
	inquiry,
	actorId,
	canReply,
	canManage,
	teamMembers,
	status,
	assignedToUserId,
	internalNotes,
	isNotesOpen,
	isSaving,
	isDeleting,
	isTogglingBot,
	onBack,
	onStatusChange,
	onAssigneeChange,
	onToggleNotes,
	onCloseNotes,
	onInternalNotesChange,
	onSaveNotes,
	onToggleBot,
	onCallTapped,
	onRequestDelete,
}: InquiryThreadHeaderProps) {
	const isRegistered = Boolean(inquiry.customerId);
	return (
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
								onChange={(e) => onStatusChange(e.target.value as AdminInquiryStatus)}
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
								onChange={(e) => onAssigneeChange(e.target.value)}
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
					<Button variant={internalNotes ? "primary" : "outline"} size="sm" leadingIcon={<FileText size={12} />} onClick={onToggleNotes} className="relative">
						Notes
						{internalNotes && <span className="size-1.5 rounded-full bg-positive-400" />}
					</Button>

					{/* Bot Toggle */}
					{canReply && (
						<Button
							variant={inquiry.assistantPaused ? "danger" : "outline"}
							size="sm"
							leadingIcon={<Bot size={12} />}
							onClick={() => onToggleBot(inquiry.assistantPaused)}
							isLoading={isTogglingBot}
							disabled={isSaving || isDeleting}
						>
							{inquiry.assistantPaused ? "Resume Bot" : "Pause Bot"}
						</Button>
					)}

					{/* Direct Phone Call */}
					<Button variant="outline" size="sm" leadingIcon={<Phone size={12} />} onClick={() => onCallTapped(inquiry.phoneNumber)} aria-label="Call phone">
						Call
					</Button>

					{canManage && (
						<Button variant="danger" size="sm" onClick={onRequestDelete} disabled={isSaving || isDeleting}>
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
						<button type="button" onClick={onCloseNotes} className="text-[var(--color-ink-400)] hover:text-[var(--color-ink-700)]">
							<X size={14} />
						</button>
					</div>
					<textarea
						rows={3}
						value={internalNotes}
						onChange={(e) => onInternalNotesChange(e.target.value)}
						placeholder="Add private context, customer preferences, or deal notes..."
						className="w-full rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-2.5 text-xs text-[var(--color-ink-900)] placeholder:text-[var(--color-ink-400)] focus:border-[var(--color-accent-600)] focus:outline-none"
					/>
					<div className="mt-2 flex justify-end gap-2">
						<Button size="sm" variant="outline" onClick={onCloseNotes}>
							Cancel
						</Button>
						<Button size="sm" variant="primary" onClick={onSaveNotes} isLoading={isSaving}>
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
							: "border-danger-200 bg-danger-50 text-danger-900",
					)}
				>
					<div className="flex items-center gap-2">
						<AlertTriangle size={14} className="shrink-0 text-danger-500" />
						<span>
							<strong>{inquiry.assistantPauseReason === "manual" ? "AI Bot is paused manually." : "Customer requested human support (Escalated)."}</strong>{" "}
							{inquiry.assistantPauseReason === "manual" ? "Automated replies are off." : "The AI flagged this conversation for a team member to step in."}
						</span>
					</div>
					{canReply && (
						<button type="button" onClick={() => onToggleBot(true)} className="shrink-0 font-semibold underline hover:opacity-80">
							Resume AI
						</button>
					)}
				</div>
			)}
		</div>
	);
}
