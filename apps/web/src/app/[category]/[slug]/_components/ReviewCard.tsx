import { BadgeCheck } from "lucide-react";

import { formatStoreDate } from "@store/shared";

import { RatingStars } from "@/components/shared/RatingStars";
import type { PublicReview } from "@/lib/reviews/reviewQueries";

/** One approved review (server-rendered on the PDP, reused by "Show more"). */
export function ReviewCard({ review }: { review: PublicReview }) {
	return (
		<li className="px-4 py-4 md:px-5">
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
				<RatingStars rating={review.rating} size={13} label={`${review.rating} out of 5 stars`} />
				{review.title ? <h3 className="text-[14px] font-semibold text-[var(--color-ink-900)]">{review.title}</h3> : null}
			</div>
			<p className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px] text-[var(--color-ink-500)]">
				<span className="font-medium text-[var(--color-ink-700)]">{review.reviewerName}</span>
				<span className="inline-flex items-center gap-1 text-[var(--color-success-700)]">
					<BadgeCheck size={12} aria-hidden /> Verified purchase
				</span>
				<time dateTime={review.createdAt}>{formatStoreDate(review.createdAt, { day: "numeric", month: "short", year: "numeric" })}</time>
				{review.variantSummary ? <span>· {review.variantSummary}</span> : null}
			</p>
			<p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed text-[var(--color-ink-700)]">{review.body}</p>
			{review.reply ? (
				<div className="mt-3 rounded-[var(--radius-md)] border-l-2 border-[var(--color-accent-400)] bg-[var(--color-canvas-deep)]/60 px-3 py-2">
					<p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">Store reply</p>
					<p className="mt-1 whitespace-pre-line text-[13px] text-[var(--color-ink-700)]">{review.reply.body}</p>
				</div>
			) : null}
		</li>
	);
}
