"use client";

import Link from "next/link";
import { MessageSquare } from "lucide-react";
import { StatusPill, type StatusTone } from "@/components/shared/StatusPill";
import { formatTimeAgo } from "@store/shared";
import type { AdminInquirySummary } from "@/types/models";

const INQUIRY_STATUS_TONE: Record<string, StatusTone> = {
	open: "info",
	"awaiting-customer": "warn",
	resolved: "success",
};

export function CustomerInquiriesTab({ inquiries, phoneNumber, compact }: { inquiries: AdminInquirySummary[]; phoneNumber: string; compact?: boolean }) {
	if (inquiries.length === 0) {
		return (
			<p className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-ink-200)] px-4 py-8 text-center text-xs text-[var(--color-ink-500)]">
				No inquiries linked to this customer.
				{!compact ? (
					<>
						{" "}
						Threads may still exist under phone{" "}
						<Link href="/inquiries" className="font-semibold text-[var(--color-accent-700)]">
							{phoneNumber}
						</Link>
						.
					</>
				) : null}
			</p>
		);
	}
	return (
		<ul className="space-y-2">
			{inquiries.map((inquiry) => (
				<li key={inquiry.id}>
					<Link
						href={`/inquiries?inquiry=${inquiry.id}`}
						className="flex items-start justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-3 py-2.5 transition-colors hover:bg-[var(--color-canvas-deep)]"
					>
						<span className="min-w-0">
							<span className="flex items-center gap-2">
								<MessageSquare size={13} className="shrink-0 text-[var(--color-ink-400)]" />
								<span className="truncate text-sm font-semibold text-[var(--color-ink-900)]">{inquiry.subjectProductName ?? "General inquiry"}</span>
							</span>
							<span className="mt-0.5 block truncate text-[10px] text-[var(--color-ink-500)]">{inquiry.lastMessagePreview || "No messages"}</span>
						</span>
						<span className="shrink-0 text-right">
							<StatusPill tone={INQUIRY_STATUS_TONE[inquiry.status] ?? "neutral"}>{inquiry.status}</StatusPill>
							<span className="mt-1 block text-[10px] text-[var(--color-ink-400)]">{formatTimeAgo(inquiry.lastMessageAt)}</span>
						</span>
					</Link>
				</li>
			))}
		</ul>
	);
}
