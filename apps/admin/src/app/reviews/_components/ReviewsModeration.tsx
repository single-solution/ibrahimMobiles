"use client";

import { useState } from "react";
import { Check, ExternalLink, MessageSquareReply, Star, X } from "lucide-react";
import { Button, useStoreSettings } from "@store/ui";
import { formatStoreDateTime, ratingStars, resolvePublicSiteUrl, REVIEW_REPLY_MAX_LENGTH, type ReviewStatus } from "@store/shared";

import { StatusPill, type StatusTone } from "@/components/shared/StatusPill";
import { WorkspaceEmptyPane, WorkspaceFilterChip, WorkspaceFrame, WorkspacePaneHeader } from "@/components/shared/workspaceUi";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import type { AdminReview, AdminReviewPage } from "@/lib/reviews/reviewAdmin";

const STATUS_TABS: Array<{ status: ReviewStatus; label: string }> = [
	{ status: "pending", label: "Pending" },
	{ status: "approved", label: "Approved" },
	{ status: "rejected", label: "Rejected" },
];

const STATUS_TONE: Record<ReviewStatus, StatusTone> = { pending: "warn", approved: "success", rejected: "danger" };

export function ReviewsModeration({ initial }: { initial: AdminReviewPage }) {
	const [status, setStatus] = useState<ReviewStatus>("pending");
	const [page, setPage] = useState<AdminReviewPage>(initial);
	const [isLoading, setIsLoading] = useState(false);
	const toast = useToast();

	async function load(nextStatus: ReviewStatus, cursor?: string) {
		setIsLoading(true);
		try {
			const params = new URLSearchParams({ status: nextStatus, ...(cursor ? { cursor } : {}) });
			const data = await apiFetch<AdminReviewPage>(`/api/reviews?${params.toString()}`);
			setPage((current) => (cursor ? { ...data, reviews: [...current.reviews, ...data.reviews] } : data));
		} catch {
			toast.danger("Could not load reviews.");
		} finally {
			setIsLoading(false);
		}
	}

	function selectStatus(next: ReviewStatus) {
		setStatus(next);
		void load(next);
	}

	function applyUpdate(updated: AdminReview, previousStatus: ReviewStatus) {
		setPage((current) => {
			const moved = updated.status !== status;
			const counts = { ...current.counts };
			if (updated.status !== previousStatus) {
				counts[previousStatus] = Math.max(0, counts[previousStatus] - 1);
				counts[updated.status] += 1;
			}
			return {
				...current,
				counts,
				reviews: moved ? current.reviews.filter((review) => review.id !== updated.id) : current.reviews.map((review) => (review.id === updated.id ? updated : review)),
			};
		});
	}

	return (
		<WorkspaceFrame>
			<WorkspacePaneHeader
				iconElement={<Star size={15} />}
				title="Product reviews"
				subtitle="Verified-purchase reviews from delivered orders. Only approved reviews appear on the storefront and in search results."
				search={
					<div className="flex flex-wrap gap-1.5">
						{STATUS_TABS.map((tab) => (
							<WorkspaceFilterChip key={tab.status} label={tab.label} count={page.counts[tab.status]} isActive={status === tab.status} onClick={() => selectStatus(tab.status)} />
						))}
					</div>
				}
			/>
			{page.reviews.length === 0 ? (
				<WorkspaceEmptyPane
					iconElement={<Star size={22} />}
					title={isLoading ? "Loading…" : `No ${status} reviews`}
					description="Customers can review items from their delivered orders."
				/>
			) : (
				<ul className="flex-1 divide-y divide-[var(--color-ink-100)] overflow-y-auto">
					{page.reviews.map((review) => (
						<ReviewRow key={review.id} review={review} onUpdated={applyUpdate} />
					))}
					{page.nextCursor ? (
						<li className="p-3 text-center">
							<Button type="button" variant="secondary" size="sm" disabled={isLoading} onClick={() => void load(status, page.nextCursor ?? undefined)}>
								{isLoading ? "Loading…" : "Load more"}
							</Button>
						</li>
					) : null}
				</ul>
			)}
		</WorkspaceFrame>
	);
}

function ReviewRow({ review, onUpdated }: { review: AdminReview; onUpdated: (review: AdminReview, previousStatus: ReviewStatus) => void }) {
	const [reply, setReply] = useState(review.reply?.body ?? "");
	const [isReplyOpen, setIsReplyOpen] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const toast = useToast();
	const storefrontUrl = resolvePublicSiteUrl(useStoreSettings().publicSiteUrl);

	async function update(payload: { status?: ReviewStatus; reply?: string }) {
		setIsSaving(true);
		try {
			const updated = await apiFetch<AdminReview>(`/api/reviews/${review.id}`, { method: "PATCH", json: payload });
			onUpdated(updated, review.status);
			toast.success(payload.status ? `Review ${payload.status}` : "Reply saved");
			if (payload.reply !== undefined) setIsReplyOpen(false);
		} catch {
			toast.danger("Could not update the review.");
		} finally {
			setIsSaving(false);
		}
	}

	return (
		<li className="space-y-2 px-3 py-3 md:px-4">
			<div className="flex flex-wrap items-center gap-2">
				<span aria-label={`${review.rating} out of 5 stars`} className="text-[14px] tracking-tight text-[var(--color-accent-600)]">
					{ratingStars(review.rating)}
				</span>
				<StatusPill tone={STATUS_TONE[review.status]}>{review.status}</StatusPill>
				<span className="text-[12px] font-semibold text-[var(--color-ink-900)]">{review.productName}</span>
				{review.variantSummary ? <span className="text-[11.5px] text-[var(--color-ink-500)]">{review.variantSummary}</span> : null}
			</div>
			<p className="text-[11.5px] text-[var(--color-ink-500)]">
				{review.reviewerName} · order{" "}
				<a href={`/orders?order=${encodeURIComponent(review.orderNumber)}`} className="font-mono hover:underline">
					{review.orderNumber}
				</a>{" "}
				· {formatStoreDateTime(review.createdAt, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
			</p>
			{review.title ? <p className="text-[13px] font-semibold text-[var(--color-ink-900)]">{review.title}</p> : null}
			<p className="whitespace-pre-line text-[13px] leading-relaxed text-[var(--color-ink-700)]">{review.body}</p>
			{review.reply && !isReplyOpen ? (
				<p className="rounded-[var(--radius-md)] border-l-2 border-[var(--color-accent-400)] bg-[var(--color-canvas-deep)] px-3 py-2 text-[12.5px] text-[var(--color-ink-700)]">
					<span className="font-semibold">Store reply:</span> {review.reply.body}
				</p>
			) : null}
			{isReplyOpen ? (
				<div className="space-y-2">
					<label htmlFor={`reply-${review.id}`} className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">
						Public reply (leave empty to remove)
					</label>
					<textarea
						id={`reply-${review.id}`}
						value={reply}
						onChange={(event) => setReply(event.target.value)}
						rows={3}
						maxLength={REVIEW_REPLY_MAX_LENGTH}
						className="w-full rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-3 py-2 text-[13px] focus:border-[var(--color-accent-500)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-500)]/30"
					/>
					<div className="flex gap-2">
						<Button type="button" size="sm" variant="primary" disabled={isSaving} onClick={() => void update({ reply })}>
							Save reply
						</Button>
						<Button type="button" size="sm" variant="secondary" disabled={isSaving} onClick={() => setIsReplyOpen(false)}>
							Cancel
						</Button>
					</div>
				</div>
			) : null}
			<div className="flex flex-wrap items-center gap-2 pt-1">
				{review.status !== "approved" ? (
					<Button type="button" size="sm" variant="primary" leadingIcon={<Check size={13} />} disabled={isSaving} onClick={() => void update({ status: "approved" })}>
						Approve
					</Button>
				) : null}
				{review.status !== "rejected" ? (
					<Button type="button" size="sm" variant="secondary" leadingIcon={<X size={13} />} disabled={isSaving} onClick={() => void update({ status: "rejected" })}>
						Reject
					</Button>
				) : null}
				{!isReplyOpen ? (
					<Button type="button" size="sm" variant="secondary" leadingIcon={<MessageSquareReply size={13} />} disabled={isSaving} onClick={() => setIsReplyOpen(true)}>
						{review.reply ? "Edit reply" : "Reply"}
					</Button>
				) : null}
				{review.productSlug && review.categorySlug && review.status === "approved" ? (
					<a
						href={`${storefrontUrl}/${review.categorySlug}/${review.productSlug}#reviews`}
						target="_blank"
						rel="noopener noreferrer"
						className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-accent-700)] hover:underline"
					>
						View on store <ExternalLink size={12} aria-hidden />
					</a>
				) : null}
			</div>
		</li>
	);
}
