"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type Product, type StoredImage } from "@store/shared";
import { GradeBadge } from "@/components/shared/GradeBadge";
import { ProductImage } from "@/components/shared/ProductImage";
import { getProductGradesInDisplayOrder, getVariantsInDisplayOrder, scopeProductToGrade } from "@/lib/productSummary";
import { useAttributesForCategory, useGradesForCategory } from "@/lib/core/storefrontReferenceContext";

import { OVERLAY_CHIP_ROW_MAX_PX, TITLE_CHIP_ROW_MAX_PX, getAttributeChipGroups, type ProductCardMediaSlide } from "./productCardChipModel";
import { GroupedAttributeChipRow } from "./productCardChipRow";
import { ProductDealAvailableBadge } from "./ProductDealAvailableBadge";

const GRADE_CYCLE_MS = 2000;
/** Stagger buckets: cards advance on one of N sub-ticks so a grid does not
 *  flip in lock-step, while still sharing a single timer. */
const CYCLE_PHASE_BUCKETS = 4;
const CYCLE_TICK_MS = GRADE_CYCLE_MS / CYCLE_PHASE_BUCKETS;

export function buildProductCardGradeSlides(
	catalog: Product,
	attributes: ReturnType<typeof useAttributesForCategory>,
	categoryGrades: ReturnType<typeof useGradesForCategory>,
): ProductCardMediaSlide[] {
	// Hero stays static across grades now that images live on the product;
	// only the grade badge + chip rows cycle per grade.
	const orderedGradeSlugs = getProductGradesInDisplayOrder(catalog, categoryGrades);
	return orderedGradeSlugs.map((gradeSlug) => {
		const scoped = scopeProductToGrade(catalog, gradeSlug);
		return {
			slideKey: gradeSlug,
			gradeSlug,
			titleChipGroups: getAttributeChipGroups(scoped, attributes, "title-chips"),
			overlayChipGroups: getAttributeChipGroups(scoped, attributes, "image-overlay"),
		};
	});
}

export function buildProductCardVariantSlides(catalog: Product, variants: Product["variants"], attributes: ReturnType<typeof useAttributesForCategory>): ProductCardMediaSlide[] {
	return getVariantsInDisplayOrder(variants).map((variant) => {
		const scoped: Product = { ...catalog, variants: [variant] };
		return {
			slideKey: variant.id,
			titleChipGroups: getAttributeChipGroups(scoped, attributes, "title-chips"),
			overlayChipGroups: getAttributeChipGroups(scoped, attributes, "image-overlay"),
		};
	});
}

export function ProductCardMediaCycle({
	slides,
	activeIndex,
	categorySlug,
	name,
	brandName,
	brandSlug,
	pinnedGradeSlug,
	heroImage,
	priority = false,
	offerCount = 0,
}: {
	slides: ProductCardMediaSlide[];
	activeIndex: number;
	categorySlug: string;
	name: string;
	brandName: string;
	brandSlug: string;
	pinnedGradeSlug?: string;
	/** Single product gallery hero shown beneath the cycling overlays. */
	heroImage?: StoredImage;
	/** Preload the hero — used for above-the-fold cards. */
	priority?: boolean;
	/** Product-level deal hint — not tied to the cycling grade / variant slide. */
	offerCount?: number;
}) {
	function renderDealAvailableBadge() {
		if (offerCount <= 0) {
			return null;
		}
		return <ProductDealAvailableBadge offerCount={offerCount} />;
	}

	return (
		<>
			{/* Hero stays static — images live at the product level, so the
          background never crossfades. Overlays (grade badge, attribute
          chips) keep cycling so each slide still has a distinct look. */}
			<div className="absolute inset-0 transition-transform duration-500 ease-out group-hover:scale-[1.04]">
				<ProductImage image={heroImage} variant="card" name={name} brandName={brandName} brandSlug={brandSlug} priority={priority} />
			</div>

			{/* Grade badge — when the badge follows the slide, stack every grade so
          we never flash between labels of different widths. When pinned (grade
          listing), just render the one badge. */}
			{offerCount > 0 ? <div className="absolute left-1.5 top-1.5 z-10 md:left-3 md:top-3">{renderDealAvailableBadge()}</div> : null}

			{pinnedGradeSlug ? (
				<div className="absolute right-1.5 top-1.5 z-10 md:right-3 md:top-3">
					<GradeBadge categorySlug={categorySlug} gradeSlug={pinnedGradeSlug} size="sm" />
				</div>
			) : slides.some((slide) => slide.gradeSlug) ? (
				<div className="absolute right-1.5 top-1.5 z-10 md:right-3 md:top-3">
					<div className="card-fade-stack justify-items-end">
						{slides.map((slide, index) =>
							slide.gradeSlug ? (
								<div key={slide.slideKey} className={`card-fade-stack__layer ${index === activeIndex ? "card-fade-stack__layer--active" : ""}`} aria-hidden={index !== activeIndex}>
									<GradeBadge categorySlug={categorySlug} gradeSlug={slide.gradeSlug} size="sm" />
								</div>
							) : null,
						)}
					</div>
				</div>
			) : null}

			{/* Overlay chips — same stacked crossfade. The container anchors at the
          bottom-left of the image well; each slide's chip row sits in its own
          grid cell layered on top. */}
			{slides.some((slide) => slide.overlayChipGroups.length > 0) ? (
				<div className="card-fade-stack absolute bottom-1.5 left-1.5 z-10 max-w-[calc(100%-12px)] md:bottom-3 md:left-3">
					{slides.map((slide, index) =>
						slide.overlayChipGroups.length > 0 ? (
							<div key={slide.slideKey} className={`card-fade-stack__layer ${index === activeIndex ? "card-fade-stack__layer--active" : ""}`} aria-hidden={index !== activeIndex}>
								<GroupedAttributeChipRow groups={slide.overlayChipGroups} maxHeightPx={OVERLAY_CHIP_ROW_MAX_PX} variant="overlay" />
							</div>
						) : null,
					)}
				</div>
			) : null}
		</>
	);
}

export function ProductCardTitleChipCycle({ slides, activeIndex }: { slides: ProductCardMediaSlide[]; activeIndex: number }) {
	// Stacked crossfade inside the reserved chip slot (min-h-[2.25rem]). All
	// chip rows occupy the same grid cell so the row never collapses or jumps
	// between slides.
	return (
		<div className="card-fade-stack h-full w-full">
			{slides.map((slide, index) => (
				<div key={slide.slideKey} className={`card-fade-stack__layer ${index === activeIndex ? "card-fade-stack__layer--active" : ""}`} aria-hidden={index !== activeIndex}>
					<GroupedAttributeChipRow groups={slide.titleChipGroups} maxHeightPx={TITLE_CHIP_ROW_MAX_PX} />
				</div>
			))}
		</div>
	);
}

/* ─────────────── Shared, visibility-aware slide ticker ───────────────
 * One module-level interval drives every cycling card. It only runs while
 * at least one subscribed card is inside the viewport (single shared
 * IntersectionObserver), not hover/focus-paused, and the tab is visible.
 * Off-screen cards never re-render. */

interface SlideCycleSubscriber {
	inView: boolean;
	paused: boolean;
	phase: number;
	advance: () => void;
}

const cycleSubscribers = new Map<Element, SlideCycleSubscriber>();
let cycleObserver: IntersectionObserver | null = null;
let cycleIntervalId: ReturnType<typeof setInterval> | null = null;
let cycleTickCount = 0;
let cycleVisibilityListenerAttached = false;

function hasActiveCycleSubscriber(): boolean {
	for (const subscriber of cycleSubscribers.values()) {
		if (subscriber.inView && !subscriber.paused) {
			return true;
		}
	}
	return false;
}

function onCycleTick() {
	cycleTickCount = (cycleTickCount + 1) % CYCLE_PHASE_BUCKETS;
	for (const subscriber of cycleSubscribers.values()) {
		if (subscriber.inView && !subscriber.paused && subscriber.phase === cycleTickCount) {
			subscriber.advance();
		}
	}
}

function syncCycleTicker() {
	const shouldRun = typeof document !== "undefined" && document.visibilityState === "visible" && hasActiveCycleSubscriber();
	if (shouldRun && cycleIntervalId === null) {
		cycleIntervalId = setInterval(onCycleTick, CYCLE_TICK_MS);
	} else if (!shouldRun && cycleIntervalId !== null) {
		clearInterval(cycleIntervalId);
		cycleIntervalId = null;
	}
}

function getCycleObserver(): IntersectionObserver | null {
	if (typeof window === "undefined" || !("IntersectionObserver" in window)) {
		return null;
	}
	if (!cycleObserver) {
		cycleObserver = new IntersectionObserver((entries) => {
			for (const entry of entries) {
				const subscriber = cycleSubscribers.get(entry.target);
				if (subscriber) {
					subscriber.inView = entry.isIntersecting;
				}
			}
			syncCycleTicker();
		});
	}
	return cycleObserver;
}

function subscribeSlideCycle(element: Element, subscriber: SlideCycleSubscriber): () => void {
	if (!cycleVisibilityListenerAttached && typeof document !== "undefined") {
		cycleVisibilityListenerAttached = true;
		document.addEventListener("visibilitychange", syncCycleTicker);
	}
	const observer = getCycleObserver();
	// No IntersectionObserver (very old browsers): treat as always in view.
	subscriber.inView = observer === null;
	cycleSubscribers.set(element, subscriber);
	observer?.observe(element);
	syncCycleTicker();
	return () => {
		observer?.unobserve(element);
		if (cycleSubscribers.get(element) === subscriber) {
			cycleSubscribers.delete(element);
		}
		syncCycleTicker();
	};
}

/**
 * Cycles `activeIndex` through `slideCount` slides while the element
 * attached via `ref` is on screen. Disabled entirely under
 * `prefers-reduced-motion: reduce`.
 */
export function useSlideCycle(slideCount: number, cycleKey: string, enabled: boolean) {
	const prefersReducedMotion = usePrefersReducedMotion();
	const [index, setIndex] = useState(0);
	const [node, setNode] = useState<Element | null>(null);
	const subscriberRef = useRef<SlideCycleSubscriber | null>(null);
	const phase = useMemo(() => hashCycleOffset(cycleKey, CYCLE_PHASE_BUCKETS), [cycleKey]);
	const shouldAnimate = enabled && !prefersReducedMotion && slideCount > 1;

	useEffect(() => {
		if (!shouldAnimate || !node) {
			return;
		}
		const subscriber: SlideCycleSubscriber = {
			inView: false,
			paused: false,
			phase,
			advance: () => setIndex((current) => (current + 1) % slideCount),
		};
		subscriberRef.current = subscriber;
		const unsubscribe = subscribeSlideCycle(node, subscriber);
		return () => {
			subscriberRef.current = null;
			unsubscribe();
		};
	}, [shouldAnimate, node, slideCount, phase]);

	const setPaused = useCallback((paused: boolean) => {
		const subscriber = subscriberRef.current;
		if (!subscriber || subscriber.paused === paused) {
			return;
		}
		subscriber.paused = paused;
		syncCycleTicker();
	}, []);

	const ref = useCallback((element: Element | null) => {
		setNode(element);
	}, []);

	return {
		activeIndex: shouldAnimate ? index % slideCount : 0,
		setPaused,
		ref,
	};
}

function hashCycleOffset(seed: string, modulo: number): number {
	let hash = 0;
	for (let index = 0; index < seed.length; index += 1) {
		hash = (hash + seed.charCodeAt(index) * (index + 1)) % modulo;
	}
	return hash;
}

function usePrefersReducedMotion(): boolean {
	const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

	useEffect(() => {
		const media = window.matchMedia("(prefers-reduced-motion: reduce)");
		const sync = () => setPrefersReducedMotion(media.matches);
		sync();
		media.addEventListener("change", sync);
		return () => media.removeEventListener("change", sync);
	}, []);

	return prefersReducedMotion;
}
