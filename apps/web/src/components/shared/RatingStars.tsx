import { Star } from "lucide-react";

import { classNames, REVIEW_RATING_MAX } from "@store/shared";

interface RatingStarsProps {
	/** 0–5, fractional allowed (rounded to the nearest half for display). */
	rating: number;
	size?: number;
	className?: string;
	/** Accessible label; defaults to "Rated X out of 5". */
	label?: string;
}

/** Read-only star row — server-renderable, one accessible label for the group. */
export function RatingStars({ rating, size = 14, className, label }: RatingStarsProps) {
	const rounded = Math.round(Math.max(0, Math.min(REVIEW_RATING_MAX, rating)) * 2) / 2;
	return (
		<span role="img" aria-label={label ?? `Rated ${rating.toFixed(1)} out of ${REVIEW_RATING_MAX}`} className={classNames("inline-flex items-center gap-0.5", className)}>
			{Array.from({ length: REVIEW_RATING_MAX }, (_, index) => {
				const fill = rounded >= index + 1 ? "full" : rounded >= index + 0.5 ? "half" : "empty";
				return (
					<span key={index} aria-hidden className="relative inline-block" style={{ width: size, height: size }}>
						<Star size={size} className="absolute inset-0 text-[var(--color-ink-200)]" fill="currentColor" strokeWidth={0} />
						{fill !== "empty" ? (
							<span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: fill === "full" ? size : size / 2 }}>
								<Star size={size} className="text-[var(--color-accent-500)]" fill="currentColor" strokeWidth={0} />
							</span>
						) : null}
					</span>
				);
			})}
		</span>
	);
}
