"use client";

import { Heart } from "lucide-react";

import { classNames } from "@store/shared";

import { useToast } from "@/components/ui/Toast";
import { useWishlist } from "@/lib/wishlist/useWishlist";

interface WishlistButtonProps {
	productId: string;
	productName: string;
	variant?: "card" | "pdp";
	className?: string;
}

/** Heart toggle — a real `<button aria-pressed>`, never nested inside a link. */
export function WishlistButton({ productId, productName, variant = "card", className }: WishlistButtonProps) {
	const { isSaved, toggle, isReady } = useWishlist();
	const { toast } = useToast();
	const saved = isReady && isSaved(productId);

	async function handleClick(event: React.MouseEvent<HTMLButtonElement>) {
		event.preventDefault();
		event.stopPropagation();
		const nowSaved = await toggle(productId);
		if (nowSaved !== saved) {
			toast(nowSaved ? `${productName} saved to your wishlist` : `${productName} removed from your wishlist`);
		} else {
			toast("Could not update your wishlist. Try again.", { tone: "info" });
		}
	}

	return (
		<button
			type="button"
			onClick={(event) => void handleClick(event)}
			aria-pressed={saved}
			aria-label={saved ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`}
			className={classNames(
				"tap focus-ring grid place-items-center rounded-full border transition-colors",
				variant === "card"
					? "size-8 border-[var(--color-ink-100)] bg-[var(--color-surface)]/90 shadow-[var(--shadow-sm)] backdrop-blur md:size-9"
					: "size-10 border-[var(--color-ink-200)] bg-[var(--color-surface)] hover:border-[var(--color-ink-400)]",
				className,
			)}
		>
			<Heart
				size={variant === "card" ? 15 : 18}
				aria-hidden
				className={saved ? "text-[var(--color-danger-500)]" : "text-[var(--color-ink-600)]"}
				fill={saved ? "currentColor" : "none"}
			/>
		</button>
	);
}
