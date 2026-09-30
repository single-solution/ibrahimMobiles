"use client";

import { useId, useRef, useState } from "react";
import { Star } from "lucide-react";

import { REVIEW_BODY_MAX_LENGTH, REVIEW_BODY_MIN_LENGTH, REVIEW_RATING_MAX, REVIEW_TITLE_MAX_LENGTH, validateReviewInput } from "@store/shared";

import { Input } from "@/components/ui/Input";

interface OrderReviewFormProps {
	orderNumber: string;
	productId: string;
	productName: string;
}

type FieldErrors = { rating?: string; body?: string };

export function OrderReviewForm({ orderNumber, productId, productName }: OrderReviewFormProps) {
	const [rating, setRating] = useState(0);
	const [title, setTitle] = useState("");
	const [body, setBody] = useState("");
	const [errors, setErrors] = useState<FieldErrors>({});
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [isDone, setIsDone] = useState(false);
	const ratingGroupRef = useRef<HTMLDivElement>(null);
	const bodyRef = useRef<HTMLTextAreaElement>(null);
	const ids = { rating: useId(), ratingError: useId(), body: useId(), bodyError: useId(), bodyHint: useId() };

	async function handleSubmit(event: React.FormEvent) {
		event.preventDefault();
		const nextErrors: FieldErrors = {};
		if (rating < 1) nextErrors.rating = "Choose a star rating.";
		const validated = validateReviewInput({ rating: rating || 1, title, body });
		if (!validated.ok && body.trim().length < REVIEW_BODY_MIN_LENGTH) nextErrors.body = validated.error;
		setErrors(nextErrors);
		if (nextErrors.rating) {
			ratingGroupRef.current?.querySelector<HTMLInputElement>("input")?.focus();
			return;
		}
		if (nextErrors.body) {
			bodyRef.current?.focus();
			return;
		}
		setIsSubmitting(true);
		setSubmitError(null);
		try {
			const response = await fetch("/api/account/reviews", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ orderNumber, productId, rating, title, body }),
			});
			const data = (await response.json().catch(() => null)) as { error?: string } | null;
			if (!response.ok) {
				setSubmitError(data?.error ?? "Could not save your review. Please try again.");
				return;
			}
			setIsDone(true);
		} catch {
			setSubmitError("Could not save your review. Check your connection and try again.");
		} finally {
			setIsSubmitting(false);
		}
	}

	if (isDone) {
		return (
			<p role="status" className="mt-2 text-[12.5px] text-[var(--color-success-700)]">
				Thanks! Your review is waiting for approval.
			</p>
		);
	}

	return (
		<form onSubmit={(event) => void handleSubmit(event)} noValidate className="mt-3 space-y-3">
			<fieldset>
				<legend id={ids.rating} className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">
					Your rating for {productName}
				</legend>
				<div
					ref={ratingGroupRef}
					role="radiogroup"
					aria-labelledby={ids.rating}
					aria-invalid={errors.rating ? true : undefined}
					aria-describedby={errors.rating ? ids.ratingError : undefined}
					className="flex gap-1"
				>
					{Array.from({ length: REVIEW_RATING_MAX }, (_, index) => {
						const value = index + 1;
						return (
							<label key={value} className="tap cursor-pointer rounded-md p-0.5 focus-within:ring-2 focus-within:ring-[var(--color-accent-500)]">
								<input type="radio" name={`rating-${productId}`} value={value} checked={rating === value} onChange={() => setRating(value)} className="sr-only" />
								<span className="sr-only">
									{value} {value === 1 ? "star" : "stars"}
								</span>
								<Star size={24} aria-hidden className={value <= rating ? "text-[var(--color-accent-500)]" : "text-[var(--color-ink-200)]"} fill="currentColor" strokeWidth={0} />
							</label>
						);
					})}
				</div>
				{errors.rating ? (
					<p id={ids.ratingError} className="mt-1 text-[12.5px] font-medium text-[var(--color-danger-700)]">
						{errors.rating}
					</p>
				) : null}
			</fieldset>
			<Input label="Title (optional)" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={REVIEW_TITLE_MAX_LENGTH} inputSize="sm" />
			<div>
				<label htmlFor={ids.body} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">
					Your review
				</label>
				<textarea
					ref={bodyRef}
					id={ids.body}
					value={body}
					onChange={(event) => setBody(event.target.value)}
					rows={4}
					maxLength={REVIEW_BODY_MAX_LENGTH}
					required
					aria-invalid={errors.body ? true : undefined}
					aria-describedby={errors.body ? `${ids.bodyError} ${ids.bodyHint}` : ids.bodyHint}
					className="w-full rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-3.5 py-2.5 text-sm text-[var(--color-ink-900)] focus:border-[var(--color-accent-500)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-500)]/30"
				/>
				<p id={ids.bodyHint} className="mt-1 text-[11.5px] text-[var(--color-ink-500)]">
					How is it working for you? Please don&rsquo;t include phone numbers or addresses.
				</p>
				{errors.body ? (
					<p id={ids.bodyError} className="mt-1 text-[12.5px] font-medium text-[var(--color-danger-700)]">
						{errors.body}
					</p>
				) : null}
			</div>
			{submitError ? (
				<p role="alert" className="text-[12.5px] text-[var(--color-danger-700)]">
					{submitError}
				</p>
			) : null}
			<button
				type="submit"
				disabled={isSubmitting}
				className="tap focus-ring inline-flex h-10 items-center rounded-full bg-[var(--color-ink-900)] px-5 text-[13px] font-semibold text-[var(--color-canvas)] disabled:opacity-60"
			>
				{isSubmitting ? "Sending…" : "Submit review"}
			</button>
		</form>
	);
}
