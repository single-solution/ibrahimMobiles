"use client";

import Image from "next/image";
import { Paperclip, Sparkles } from "lucide-react";
import { STORE_TIME_ZONE, STORE_LOCALE } from "@store/shared";

import { getInitials } from "@/lib/initials";
import type { AdminInquiryAttachment, AdminInquiryMessage } from "@/types/models";

import { renderRichMessageBody } from "./inquiryMessageMarkdown";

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

export function InquiryMessageRow({ message }: { message: AdminInquiryMessage }) {
	const isAgent = message.author === "agent";
	const isAssistant = message.author === "assistant";
	const isCustomer = message.author === "customer";
	const attachments = message.attachments ?? [];

	const formattedTime = new Date(message.createdAt).toLocaleString(STORE_LOCALE, {
		timeZone: STORE_TIME_ZONE,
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
						<div className="space-y-1 leading-relaxed">{renderRichMessageBody(message.body)}</div>
					</div>
				</div>
			</div>
		);
	}

	if (isAssistant) {
		return (
			<div className="flex items-start gap-2.5 max-w-[85%] md:max-w-[75%] ml-auto flex-row-reverse">
				<div className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-positive-500 to-assistant-600 text-white shadow-sm">
					<Sparkles size={14} />
				</div>
				<div className="space-y-1 text-right">
					<div className="flex items-center justify-end gap-1.5 text-[11px]">
						<span className="text-[var(--color-ink-400)]">{formattedTime}</span>
						<span className="font-semibold text-positive-800">AI Assistant</span>
					</div>
					<div className="text-left rounded-2xl rounded-tr-sm border border-positive-200 bg-gradient-to-br from-positive-50/80 via-assistant-50/40 to-[var(--color-surface)] p-3.5 text-xs text-[var(--color-ink-900)] shadow-sm">
						{attachments.length > 0 && (
							<div className="mb-2 flex flex-col gap-1.5">
								{attachments.map((att, idx) => (
									<InquiryAttachmentChip key={`${message.id}-att-${idx}`} attachment={att} />
								))}
							</div>
						)}
						<div className="space-y-1 leading-relaxed">{renderRichMessageBody(message.body)}</div>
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
					<div className="space-y-1 leading-relaxed text-white/95">{renderRichMessageBody(message.body)}</div>
				</div>
			</div>
		</div>
	);
}
