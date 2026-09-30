import { formatStoreNumber } from "@store/shared";

import { RatingStars } from "@/components/shared/RatingStars";
import type { PublicReviewPage } from "@/lib/reviews/reviewQueries";

import { MoreReviews } from "./MoreReviews";
import { ReviewCard } from "./ReviewCard";

interface ProductReviewsProps {
	productId: string;
	productName: string;
	rating: { average: number; count: number } | null;
	firstPage: PublicReviewPage;
}

/**
 * Server-rendered approved reviews (page 1 in the HTML for crawlers and
 * no-JS), "Show more" fetches further pages. Renders nothing when the
 * product has no approved reviews — no empty "0 reviews" boxes.
 */
export function ProductReviews({ productId, productName, rating, firstPage }: ProductReviewsProps) {
	if (!rating || rating.count < 1 || firstPage.reviews.length === 0) {
		return null;
	}
	return (
		<section id="reviews" aria-labelledby="pdp-reviews-heading" className="reveal mt-8 scroll-mt-24 md:mt-14">
			<div className="flex flex-wrap items-end justify-between gap-3 px-1 md:px-0">
				<h2 id="pdp-reviews-heading" className="text-lg font-semibold tracking-tight text-[var(--color-ink-900)] md:text-2xl">
					Reviews of the {productName}
				</h2>
				<p className="flex items-center gap-2 text-[13px] text-[var(--color-ink-600)]">
					<RatingStars rating={rating.average} size={16} />
					<span>
						<span className="font-semibold text-[var(--color-ink-900)]">{rating.average.toFixed(1)}</span> / 5 · {formatStoreNumber(rating.count)}{" "}
						{rating.count === 1 ? "review" : "reviews"}
					</span>
				</p>
			</div>
			<ul className="mt-3 divide-y divide-[var(--color-ink-100)] rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)]">
				{firstPage.reviews.map((review) => (
					<ReviewCard key={review.id} review={review} />
				))}
				{firstPage.pageCount > 1 ? <MoreReviews productId={productId} pageCount={firstPage.pageCount} /> : null}
			</ul>
		</section>
	);
}
