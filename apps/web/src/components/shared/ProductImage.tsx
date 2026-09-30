"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";

import type { StoredImage, StoredImageVariantKey } from "@store/shared";

import { ProductVisual } from "@/components/shared/ProductVisual";
import { scheduleStateUpdate } from "@store/shared";

interface ProductImageProps {
	/** Multi-resolution image record. Optional so we can fall back to ProductVisual. */
	image?: StoredImage | null;
	/** Which pre-rendered variant to prefer for this surface. */
	variant?: StoredImageVariantKey;
	/** Display-friendly product name (for alt + fallback). */
	name: string;
	brandName: string;
	brandSlug: string;
	sizes?: string;
	/** LCP / above-the-fold: preloads (`<link rel=preload>`), eager + `fetchpriority="high"`. */
	priority?: boolean;
	/** Descriptive alt (brand + model + attributes + grade); falls back to the stored alt, then brand + name. */
	alt?: string;
	/** Override the default per-variant quality. Defaults trade ~25% bytes for
	 *  imperceptible loss at the rendered size of each surface. */
	quality?: number;
	onLoadComplete?: () => void;
}

/**
 * Per-variant quality defaults. Card / thumb surfaces render small, so a
 * lower quality knob shaves meaningful bytes without visible loss; the
 * detail/full variants stay near max for PDP hero + lightbox.
 */
const QUALITY_BY_VARIANT: Record<StoredImageVariantKey, number> = {
	thumb: 65,
	card: 70,
	detail: 80,
	full: 85,
};

/**
 * Hero image for the storefront product card and PDP.
 *
 * Reads from a `StoredImage`. The caller picks the variant (`thumb`, `card`, `detail`, `full`).
 */
export function ProductImage({
	image,
	variant = "card",
	name,
	brandName,
	brandSlug,
	sizes = "(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw",
	priority = false,
	alt,
	quality = QUALITY_BY_VARIANT[variant],
	onLoadComplete,
}: ProductImageProps) {
	const [hasFailed, setHasFailed] = useState(false);
	// `fadeArmed` is only ever set on the client, after hydration, for a lazy
	// image that has not finished loading yet. SSR HTML therefore always
	// paints images at full opacity (no JS gate on first paint / LCP), and
	// images that were already decoded by the time React hydrated never fade.
	const [fadeArmed, setFadeArmed] = useState(false);
	const imgRef = useRef<HTMLImageElement | null>(null);
	const hasLoadedRef = useRef(false);
	// Logical OR (not `??`) so an empty-string variant (legacy seed data that
	// wrote `""` instead of dropping the key) still falls through to the next
	// best variant rather than producing `<Image src="">`. Without this the PDP
	// hero shows a blank well while the listing card (which asks for the `card`
	// variant directly) renders fine.
	const src = image?.variants[variant] || image?.variants.card || image?.variants.full || "";
	// Skip opacity-0 fade when a blur placeholder is already painted — fading the
	// whole <Image> hides the blur and reads as a flicker. Priority (above-the-
	// fold / LCP) images never fade.
	const showLoadFade = !priority && !image?.blurDataURL;

	useEffect(() => {
		scheduleStateUpdate(() => {
			setHasFailed(false);
			const element = imgRef.current;
			const alreadyLoaded = Boolean(element?.complete && element.naturalWidth > 0);
			hasLoadedRef.current = alreadyLoaded;
			setFadeArmed(showLoadFade && !alreadyLoaded);
		});
	}, [src, showLoadFade]);

	if (hasFailed || !image || !src) {
		return <ProductVisual brandName={brandName} modelName={name} colorName="" brandSlug={brandSlug} size="md" className="product-media-well" />;
	}

	const altText = alt?.trim() || image.alt || `${brandName} ${name}`;

	return (
		<div className="product-media-well relative size-full">
			<Image
				src={src}
				alt={altText}
				fill
				sizes={sizes}
				// Next 16: `preload` replaces the deprecated `priority` and no longer
				// implies `fetchpriority` — set it explicitly for the LCP image.
				preload={priority}
				fetchPriority={priority ? "high" : undefined}
				loading={priority ? "eager" : "lazy"}
				decoding={priority ? "sync" : "async"}
				quality={quality}
				placeholder={image.blurDataURL ? "blur" : undefined}
				blurDataURL={image.blurDataURL || undefined}
				ref={imgRef}
				data-img-fade={fadeArmed ? "false" : "true"}
				className="object-cover object-center"
				onLoad={() => {
					hasLoadedRef.current = true;
					setFadeArmed(false);
					onLoadComplete?.();
				}}
				onError={() => {
					// Aborted / remounted requests can fire error after a successful
					// paint — keep the working image instead of swapping to ProductVisual.
					if (hasLoadedRef.current) return;
					setHasFailed(true);
				}}
			/>
		</div>
	);
}
