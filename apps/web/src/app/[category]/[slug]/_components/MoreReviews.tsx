"use client";

import { useState } from "react";

import type { PublicReview, PublicReviewPage } from "@/lib/reviews/reviewQueries";

import { ReviewCard } from "./ReviewCard";

/** Appends further approved-review pages under the server-rendered first page. */
export function MoreReviews({ productId, pageCount }: { productId: string; pageCount: number }) {
	const [pages, setPages] = useState<PublicReview[]>([]);
	const [nextPage, setNextPage] = useState(2);
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function loadMore() {
		setIsLoading(true);
		setError(null);
		try {
			const response = await fetch(`/api/products/${productId}/reviews?page=${nextPage}`);
			if (!response.ok) throw new Error(String(response.status));
			const data = (await response.json()) as PublicReviewPage;
			setPages((current) => [...current, ...data.reviews]);
			setNextPage((current) => current + 1);
		} catch {
			setError("Could not load more reviews. Try again.");
		} finally {
			setIsLoading(false);
		}
	}

	return (
		<>
			{pages.map((review) => (
				<ReviewCard key={review.id} review={review} />
			))}
			{nextPage <= pageCount ? (
				<li className="px-4 py-3 text-center md:px-5">
					<button
						type="button"
						onClick={() => void loadMore()}
						disabled={isLoading}
						className="tap focus-ring inline-flex h-9 items-center rounded-full border border-[var(--color-ink-200)] px-4 text-[13px] font-semibold text-[var(--color-ink-800)] hover:border-[var(--color-ink-400)] disabled:opacity-60"
					>
						{isLoading ? "Loading…" : "Show more reviews"}
					</button>
					{error ? (
						<p role="alert" className="mt-2 text-[12px] text-[var(--color-danger-700)]">
							{error}
						</p>
					) : null}
				</li>
			) : null}
		</>
	);
}
