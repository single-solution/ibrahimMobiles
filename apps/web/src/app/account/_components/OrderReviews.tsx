import { MessageSquareHeart } from "lucide-react";

import { STOREFRONT_SHELL_CLASS } from "@/lib/layout/storefrontShell";
import type { OrderReviewState } from "@/lib/reviews/orderReviews";

import { OrderReviewForm } from "./OrderReviewForm";

const STATUS_COPY = {
	pending: "Thanks! Your review is waiting for approval.",
	approved: "Published on the product page — thank you!",
	rejected: "This review wasn't published.",
} as const;

/**
 * "Review your items" block under a delivered order (`#reviews` anchor —
 * the delivered WhatsApp links here via `reviewRequestUrl`). Hidden for
 * orders that aren't delivered.
 */
export function OrderReviews({ state }: { state: OrderReviewState }) {
	if (!state.isReviewable || state.items.length === 0) {
		return null;
	}
	return (
		<section id="reviews" aria-labelledby="order-reviews-heading" className={`${STOREFRONT_SHELL_CLASS} -mt-20 scroll-mt-24 pb-24 md:-mt-10 md:pb-16`}>
			<div className="rounded-[var(--radius-xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] md:p-6">
				<h2 id="order-reviews-heading" className="flex items-center gap-2 text-[15px] font-semibold text-[var(--color-ink-900)] md:text-base">
					<MessageSquareHeart size={16} aria-hidden className="text-[var(--color-accent-700)]" />
					Review your items
				</h2>
				<p className="mt-1 text-[12.5px] text-[var(--color-ink-500)]">Your first name and last initial are shown with the review. We check reviews before publishing.</p>
				<ul className="mt-4 space-y-4">
					{state.items.map((item) => (
						<li key={item.productId} className="rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] p-3 md:p-4">
							<p className="text-[13.5px] font-semibold text-[var(--color-ink-900)]">{item.productName}</p>
							<p className="text-[12px] text-[var(--color-ink-500)]">{item.variantSummary}</p>
							{item.review ? (
								<p role="status" className="mt-2 text-[12.5px] text-[var(--color-ink-700)]">
									You rated it {item.review.rating}/5. {STATUS_COPY[item.review.status]}
								</p>
							) : (
								<OrderReviewForm orderNumber={state.orderNumber} productId={item.productId} productName={item.productName} />
							)}
						</li>
					))}
				</ul>
			</div>
		</section>
	);
}
