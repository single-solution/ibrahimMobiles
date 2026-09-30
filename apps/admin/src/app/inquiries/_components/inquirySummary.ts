import type { AdminInquiry, AdminInquirySummary } from "@/types/models";

/** List-row summary of a loaded thread (keeps the inbox list in sync). */
export function toInquirySummary(detail: AdminInquiry): AdminInquirySummary {
	return {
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
	};
}
