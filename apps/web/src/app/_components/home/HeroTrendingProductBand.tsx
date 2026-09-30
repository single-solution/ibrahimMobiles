"use client";

import { useMemo } from "react";

import { classNames } from "@store/shared";

import { HeroMaskSweepHeadline } from "@/app/_components/home/HeroMaskSweepHeadline";

/** `responsive` = one tree that adapts at the `md` breakpoint (mobile below, desktop above). */
type BandVariant = "mobile" | "desktop" | "responsive";
type FlankSide = "left" | "right";
type HeadlineDensity = "default" | "compact";

interface FlankSlot {
	size: "sm" | "md" | "lg";
	top: number;
	/** Offset from the center-facing edge (%), shop banner mid-flank spread. */
	offset: number;
	name: string;
}

const DESKTOP_SIZE_CLASS: Record<FlankSlot["size"], string> = {
	lg: "text-[22px]",
	md: "text-[17px]",
	sm: "text-sm",
};

const DESKTOP_SIZE_CLASS_COMPACT: Record<FlankSlot["size"], string> = {
	lg: "text-[18px]",
	md: "text-[15px]",
	sm: "text-[13px]",
};

const MOBILE_SIZE_CLASS: Record<FlankSlot["size"], string> = {
	lg: "text-[15px]",
	md: "text-[13px]",
	sm: "text-[11px]",
};

const MOBILE_SIZE_CLASS_COMPACT: Record<FlankSlot["size"], string> = {
	lg: "text-[13px]",
	md: "text-[11px]",
	sm: "text-[10px]",
};

const DESKTOP_COLUMN_HEIGHT = "self-stretch";
const MOBILE_COLUMN_HEIGHT = "self-stretch";

/** Deterministic 0..1 value per seed (integer hash) — identical on server and client, so no hydration drift. */
function seededUnit(seed: number): number {
	return (Math.imul(seed + 1, 2654435761) >>> 0) / 4294967296;
}

/**
 * Stable flank layout: names interleave left/right in catalog order, with a
 * seeded (not random) vertical jitter. Rendered from the first paint — no
 * post-mount shuffle, so no layout shift and no hydration mismatch.
 */
function generateFlankSlots(count: number, products: string[], side: FlankSide, wideSpread = false): FlankSlot[] {
	if (products.length === 0) {
		return [];
	}

	const sizes: FlankSlot["size"][] = ["sm", "md", "lg", "md", "sm"];
	const sideOffset = side === "left" ? 0 : 1;
	const slots: FlankSlot[] = [];

	for (let index = 0; index < count; index += 1) {
		const productIndex = (index * 2 + sideOffset) % products.length;
		const seed = index * 2 + sideOffset + count * 10;
		const top = Math.round((12 + ((index + 1) / (count + 1)) * 76 + (seededUnit(seed) - 0.5) * 8) * 100) / 100;
		// Keep anchors off the outer column edge so long names keep side-bearing room.
		const offset = wideSpread ? 32 + Math.round(seededUnit(seed + 97) * 28) : 0;

		slots.push({
			size: sizes[index % sizes.length] ?? "md",
			top,
			offset,
			name: products[productIndex] ?? "",
		});
	}

	return slots;
}

interface HeroTrendingProductBandProps {
	productNames: string[];
	variant: BandVariant;
	side: FlankSide;
	density?: HeadlineDensity;
}

interface FlankLabelsProps {
	labels: FlankSlot[];
	side: FlankSide;
	sizeClass: Record<FlankSlot["size"], string>;
	anchorClass: string;
	wideSpread: boolean;
	popCycle: number;
	/** Breakpoint visibility for the responsive variant (`md:hidden` / `hidden md:inline`). */
	visibilityClass?: string;
}

function FlankLabels({ labels, side, sizeClass, anchorClass, wideSpread, popCycle, visibilityClass }: FlankLabelsProps) {
	return labels.map((item, index) => {
		const delay = (popCycle / Math.max(labels.length, 1)) * index;
		return (
			<span
				key={`${side}-${item.name}-${index}`}
				className={classNames(
					"hero-product-pop-flank pointer-events-none absolute whitespace-nowrap font-medium tracking-tight",
					sizeClass[item.size],
					anchorClass,
					visibilityClass,
				)}
				style={{
					top: `${item.top}%`,
					...(wideSpread ? (side === "left" ? { right: `${item.offset}%` } : { left: `${item.offset}%` }) : {}),
					animationDuration: `${popCycle}s`,
					animationDelay: `${delay}s`,
					animationIterationCount: "infinite",
				}}
			>
				{item.name}
			</span>
		);
	});
}

const RESPONSIVE_COLUMN_WIDTH = "min-w-[44px] max-w-[96px] flex-1 sm:max-w-[120px] md:min-w-[96px] md:max-w-none";

export function HeroTrendingProductBand({ productNames, variant, side, density = "default" }: HeroTrendingProductBandProps) {
	const isCompact = density === "compact";
	const wideSpread = isCompact;

	const mobileLabels = useMemo(() => (variant === "desktop" ? [] : generateFlankSlots(2, productNames, side, wideSpread)), [variant, productNames, side, wideSpread]);
	const desktopLabels = useMemo(() => (variant === "mobile" ? [] : generateFlankSlots(3, productNames, side, wideSpread)), [variant, productNames, side, wideSpread]);

	const desktopSizeClass = isCompact ? DESKTOP_SIZE_CLASS_COMPACT : DESKTOP_SIZE_CLASS;
	const mobileSizeClass = isCompact ? MOBILE_SIZE_CLASS_COMPACT : MOBILE_SIZE_CLASS;
	const columnHeight = variant === "desktop" ? DESKTOP_COLUMN_HEIGHT : MOBILE_COLUMN_HEIGHT;
	const columnWidth = wideSpread
		? side === "left"
			? "min-w-0 w-full py-1 pl-2.5 sm:pl-3 md:pl-4"
			: "min-w-0 w-full py-1 pr-2.5 sm:pr-3 md:pr-4"
		: variant === "desktop"
			? "min-w-[96px] flex-1"
			: variant === "responsive"
				? RESPONSIVE_COLUMN_WIDTH
				: "min-w-[44px] max-w-[96px] flex-1 sm:max-w-[120px]";
	const anchorClass = wideSpread ? (side === "left" ? "text-right" : "text-left") : side === "left" ? "right-0 text-right" : "left-0 text-left";

	if (productNames.length === 0) {
		return <div className={classNames("shrink-0", columnWidth, columnHeight)} aria-hidden />;
	}

	return (
		<div className={classNames("relative", columnWidth, columnHeight)} aria-hidden>
			{variant !== "desktop" ? (
				<FlankLabels
					labels={mobileLabels}
					side={side}
					sizeClass={mobileSizeClass}
					anchorClass={anchorClass}
					wideSpread={wideSpread}
					popCycle={6}
					visibilityClass={variant === "responsive" ? "md:hidden" : undefined}
				/>
			) : null}
			{variant !== "mobile" ? (
				<FlankLabels
					labels={desktopLabels}
					side={side}
					sizeClass={desktopSizeClass}
					anchorClass={anchorClass}
					wideSpread={wideSpread}
					popCycle={8}
					visibilityClass={variant === "responsive" ? "hidden md:inline" : undefined}
				/>
			) : null}
		</div>
	);
}

interface HeroHeadlineWithTrendingProductsProps {
	/** Heading element for the headline (`p` when the page owns its own `<h1>`). */
	headingAs?: "h1" | "p";
	productNames: string[];
	variant: BandVariant;
	density?: HeadlineDensity;
	line1?: string;
	line1Hidden?: boolean;
	line2?: string;
	line2Hidden?: boolean;
	floatingProductsEnabled?: boolean;
}

/** Inspected / Trusted lockup with cycling product names flanking each side. */
export function HeroHeadlineWithTrendingProducts({
	productNames,
	variant,
	density = "default",
	headingAs = "h1",
	line1,
	line1Hidden,
	line2,
	line2Hidden,
	floatingProductsEnabled = true,
}: HeroHeadlineWithTrendingProductsProps) {
	const wideSpread = density === "compact";
	const showFlanks = floatingProductsEnabled && productNames.length > 0;
	const text1 = line1 !== undefined ? line1.trim() : "Inspected";
	const text2 = line2 !== undefined ? line2.trim() : "Trusted";
	const hasHeadline = (!line1Hidden && text1.length > 0) || (!line2Hidden && text2.length > 0);

	if (!showFlanks && !hasHeadline) {
		return null;
	}

	return (
		<div
			className={classNames(
				"w-full min-w-0 items-stretch",
				showFlanks
					? wideSpread
						? "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-x-3 sm:gap-x-5 md:gap-x-8 lg:gap-x-10"
						: "flex justify-between gap-2 sm:gap-3 md:gap-5 lg:gap-6"
					: "flex justify-center",
			)}
		>
			{showFlanks ? <HeroTrendingProductBand productNames={productNames} variant={variant} side="left" density={density} /> : null}
			{hasHeadline ? (
				<div className={classNames("shrink-0 self-center justify-self-center px-0.5", density === "compact" ? "py-1.5 md:py-2" : "py-1")}>
					<HeroMaskSweepHeadline as={headingAs} variant={variant} density={density} line1={line1} line1Hidden={line1Hidden} line2={line2} line2Hidden={line2Hidden} />
				</div>
			) : null}
			{showFlanks ? <HeroTrendingProductBand productNames={productNames} variant={variant} side="right" density={density} /> : null}
		</div>
	);
}
