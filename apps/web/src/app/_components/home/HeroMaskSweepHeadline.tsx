/**
 * Hero lockup — INSPECTED (outline, smaller) + TRUSTED (pakGreen fill,
 * larger). A single lime bar sweeps L→R on both lines in sync: erases the
 * strong outline on INSPECTED while painting the fill onto TRUSTED.
 * Both words use a modest scale transform anchored outward so they never collide.
 *
 * Typography: system grotesque stack (SF Pro on Apple, Segoe UI on
 * Windows, Roboto on Android, Inter elsewhere) at weight 900. We
 * intentionally avoid the storefront sans (`var(--font-sans)` →
 * Bricolage Grotesque) because its weight axis caps at 800. The
 * display token (Anton) is wrong too — tall condensed face, not a
 * grotesque.
 *
 * WebKit text-stroke is applied via inline style because the Tailwind
 * arbitrary class `[-webkit-text-stroke:...]` is parsed as a
 * negative-prefixed class and doesn't emit the property.
 */

import type { CSSProperties } from "react";

const HEADLINE_FONT_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", "Inter", Roboto, system-ui, sans-serif';

type HeroMaskVariant = "mobile" | "desktop";
type HeroHeadlineDensity = "default" | "compact";

interface HeroMaskSweepHeadlineProps {
	/**
	 * Heading element. `h1` on the About hero; `p` where the hero is only a
	 * banner above a page that owns its own `<h1>` (category listings) — one
	 * `<h1>` per page.
	 */
	as?: "h1" | "p";
	/**
	 * `responsive` renders ONE tree (one `<h1>`) whose size/tracking/stroke
	 * switch at the `md` breakpoint via CSS variables — mobile specs below,
	 * desktop specs above. Replaces rendering a mobile + a desktop copy.
	 */
	variant: HeroMaskVariant | "responsive";
	align?: "center" | "left";
	density?: HeroHeadlineDensity;
	line1?: string;
	line1Hidden?: boolean;
	line2?: string;
	line2Hidden?: boolean;
}

interface WordSpec {
	fontSize: number;
	letterSpacing: string;
}

/** Vertical stretch — default stays modest; compact (catalog banner) reads taller. */
const SCALE_BY_DENSITY = {
	default: { x: 1.06, y: 1.12 },
	compact: { x: 1.06, y: 1.28 },
} as const;
/** Matches `line-height` on `baseStyle`. */
const LINE_HEIGHT = 0.92;

function resolveScale(density: HeroHeadlineDensity) {
	return SCALE_BY_DENSITY[density];
}

/**
 * scaleY visually extends the rendered glyph past its layout box.
 * Without compensation, the flex parent's `justify-evenly` measures
 * the unscaled box and leaves a smaller visual gap above `Inspected.`
 * (origin: bottom → overflow upward) and below `Trusted.` (origin:
 * top → overflow downward) than between the other groups. We push
 * the layout box out by the exact overflow amount so the rendered
 * headline claims its true visual footprint.
 */
function scaleOverflow(fontSize: number, scaleY: number): number {
	return Math.ceil(fontSize * LINE_HEIGHT * (scaleY - 1));
}

/**
 * Mobile sizing is constrained by physical viewport width. `TRUSTED`
 * uses `whiteSpace: nowrap`, so its rendered width must fit inside
 * narrow viewports; positive tracking + scaleX are balanced with a
 * slightly smaller mobile TRUSTED size when needed.
 */
/** Neutral-to-slightly-tight tracking — avoids the old cramped -0.07em but not loose either. */
const INSPECTED_SPEC: Record<HeroMaskVariant, WordSpec> = {
	mobile: { fontSize: 54, letterSpacing: "-0.01em" },
	desktop: { fontSize: 104, letterSpacing: "-0.015em" },
};

const TRUSTED_SPEC: Record<HeroMaskVariant, WordSpec> = {
	mobile: { fontSize: 80, letterSpacing: "-0.025em" },
	desktop: { fontSize: 166, letterSpacing: "-0.02em" },
};

const INSPECTED_SPEC_COMPACT: Record<HeroMaskVariant, WordSpec> = {
	mobile: { fontSize: 50, letterSpacing: "0em" },
	desktop: { fontSize: 92, letterSpacing: "-0.01em" },
};

const TRUSTED_SPEC_COMPACT: Record<HeroMaskVariant, WordSpec> = {
	mobile: { fontSize: 72, letterSpacing: "-0.02em" },
	desktop: { fontSize: 144, letterSpacing: "-0.015em" },
};

function baseStyle(spec: WordSpec, fontWeight = 900): CSSProperties {
	return {
		fontFamily: HEADLINE_FONT_STACK,
		fontWeight,
		textTransform: "uppercase",
		lineHeight: LINE_HEIGHT,
		whiteSpace: "nowrap",
		display: "block",
		fontSize: spec.fontSize,
		letterSpacing: spec.letterSpacing,
	};
}

function outlineStyle(spec: WordSpec, strokeWidth: number, opacity = 1, fontWeight = 900): CSSProperties {
	return {
		...baseStyle(spec, fontWeight),
		color: "transparent",
		WebkitTextStroke: `${strokeWidth}px var(--color-ink-900)`,
		paintOrder: "stroke fill",
		opacity,
	};
}

function fillStyle(spec: WordSpec, fontWeight = 900): CSSProperties {
	return {
		...baseStyle(spec, fontWeight),
		color: "var(--color-accent-deep)",
	};
}

/*
 * Responsive variant: inline styles can't hold media queries, so the per-
 * breakpoint values ride in CSS variables (`--hm-*` mobile, `--hd-*`
 * desktop) and these *static* classes pick one per breakpoint.
 */
const RESPONSIVE_WORD_CLASS = "[font-size:var(--hm-fs)] [letter-spacing:var(--hm-ls)] md:[font-size:var(--hd-fs)] md:[letter-spacing:var(--hd-ls)]";
// `-webkit-text-stroke` can't be an arbitrary Tailwind property (the leading
// `-` parses as a negative modifier), so the classes pick a `--hs` custom
// property and the inline style reads `WebkitTextStrokeWidth: var(--hs)`.
const RESPONSIVE_GHOST_STROKE_CLASS = "[--hs:var(--hm-ghost)] md:[--hs:var(--hd-ghost)]";
const RESPONSIVE_FULL_STROKE_CLASS = "[--hs:var(--hm-full)] md:[--hs:var(--hd-full)]";
const RESPONSIVE_MARGIN_TOP_CLASS = "[margin-top:var(--hm-mt)] md:[margin-top:var(--hd-mt)]";
const RESPONSIVE_MARGIN_BOTTOM_CLASS = "[margin-bottom:var(--hm-mb)] md:[margin-bottom:var(--hd-mb)]";

/** Strip the breakpoint-specific props so the responsive classes can supply them. */
function responsiveWordStyle(style: CSSProperties): CSSProperties {
	const { fontSize: _fontSize, letterSpacing: _letterSpacing, WebkitTextStroke, ...rest } = style;
	void _fontSize;
	void _letterSpacing;
	if (WebkitTextStroke) {
		return { ...rest, WebkitTextStrokeWidth: "var(--hs)", WebkitTextStrokeColor: "var(--color-ink-900)" };
	}
	return rest;
}

function MaskSweepLine({
	mode,
	ghostStyle,
	fullStyle,
	ghostClassName,
	fullClassName,
	children,
}: {
	mode: "paint" | "erase";
	ghostStyle: CSSProperties;
	fullStyle: CSSProperties;
	ghostClassName?: string;
	fullClassName?: string;
	children: string;
}) {
	const fullAnim = mode === "paint" ? "hero-mask-sweep__full--paint" : "hero-mask-sweep__full--erase";

	return (
		<span className="hero-mask-sweep-line relative inline-block" aria-hidden>
			<span className={ghostClassName} style={ghostStyle}>
				{children}
			</span>
			<span className={`hero-mask-sweep__full absolute inset-0 ${fullAnim}${fullClassName ? ` ${fullClassName}` : ""}`} style={fullStyle}>
				{children}
			</span>
			<span className="hero-mask-sweep__bar" />
		</span>
	);
}

export function HeroMaskSweepHeadline({
	variant,
	align = "center",
	density = "default",
	line1 = "Inspected",
	line1Hidden = false,
	line2 = "Trusted",
	line2Hidden = false,
	as: Heading = "h1",
}: HeroMaskSweepHeadlineProps) {
	if (variant === "responsive") {
		return <ResponsiveHeroMaskSweepHeadline as={Heading} align={align} density={density} line1={line1} line1Hidden={line1Hidden} line2={line2} line2Hidden={line2Hidden} />;
	}
	const isCompact = density === "compact";
	const inspectedSpec = isCompact ? INSPECTED_SPEC_COMPACT[variant] : INSPECTED_SPEC[variant];
	const trustedSpec = isCompact ? TRUSTED_SPEC_COMPACT[variant] : TRUSTED_SPEC[variant];
	const { x: scaleX, y: scaleY } = resolveScale(density);
	const headlineWeight = 900;
	const alignClass = align === "left" ? "items-start" : "items-center";
	const xOrigin = align === "left" ? "0%" : "50%";
	const mobileInspectedStroke = isCompact ? 0.9 : 0.8;
	const mobileTrustedStroke = isCompact ? 1.1 : 1;
	const desktopInspectedStroke = isCompact ? 1.15 : 1;
	const desktopTrustedStroke = isCompact ? 1.55 : 1.4;

	const text1 = line1?.trim() || "";
	const text2 = line2?.trim() || "";
	const showLine1 = !line1Hidden && text1.length > 0;
	const showLine2 = !line2Hidden && text2.length > 0;

	if (!showLine1 && !showLine2) {
		return null;
	}

	const srText = [showLine1 ? text1 : "", showLine2 ? text2 : ""].filter(Boolean).join(" ");

	return (
		<Heading className={`flex flex-col ${alignClass}`}>
			<span className="sr-only">{srText}</span>
			{showLine1 ? (
				<span
					className="inline-block"
					style={{
						transform: `scale(${scaleX}, ${scaleY})`,
						transformOrigin: `${xOrigin} 100%`,
						marginTop: scaleOverflow(inspectedSpec.fontSize, scaleY),
					}}
				>
					<MaskSweepLine
						mode="erase"
						ghostStyle={outlineStyle(inspectedSpec, variant === "mobile" ? mobileInspectedStroke : desktopInspectedStroke, 0.35, headlineWeight)}
						fullStyle={outlineStyle(inspectedSpec, variant === "mobile" ? (isCompact ? 1.05 : 1) : desktopInspectedStroke, 1, headlineWeight)}
					>
						{text1}
					</MaskSweepLine>
				</span>
			) : null}
			{showLine2 ? (
				<span
					className="inline-block"
					style={{
						transform: `scale(${scaleX}, ${scaleY})`,
						transformOrigin: `${xOrigin} 0%`,
						marginBottom: scaleOverflow(trustedSpec.fontSize, scaleY),
					}}
				>
					<MaskSweepLine
						mode="paint"
						ghostStyle={outlineStyle(trustedSpec, variant === "mobile" ? mobileTrustedStroke : desktopTrustedStroke, 0.35, headlineWeight)}
						fullStyle={fillStyle(trustedSpec, headlineWeight)}
					>
						{text2}
					</MaskSweepLine>
				</span>
			) : null}
		</Heading>
	);
}

/** One `<h1>` for every breakpoint — same specs as the mobile/desktop variants, switched at `md`. */
function ResponsiveHeroMaskSweepHeadline({
	align = "center",
	density = "default",
	line1 = "Inspected",
	line1Hidden = false,
	line2 = "Trusted",
	line2Hidden = false,
	as: Heading = "h1",
}: Omit<HeroMaskSweepHeadlineProps, "variant">) {
	const isCompact = density === "compact";
	const inspected = isCompact ? INSPECTED_SPEC_COMPACT : INSPECTED_SPEC;
	const trusted = isCompact ? TRUSTED_SPEC_COMPACT : TRUSTED_SPEC;
	const { x: scaleX, y: scaleY } = resolveScale(density);
	const headlineWeight = 900;
	const alignClass = align === "left" ? "items-start" : "items-center";
	const xOrigin = align === "left" ? "0%" : "50%";

	const text1 = line1?.trim() || "";
	const text2 = line2?.trim() || "";
	const showLine1 = !line1Hidden && text1.length > 0;
	const showLine2 = !line2Hidden && text2.length > 0;

	if (!showLine1 && !showLine2) {
		return null;
	}

	const srText = [showLine1 ? text1 : "", showLine2 ? text2 : ""].filter(Boolean).join(" ");

	// Same stroke widths as the fixed variants (mobile / desktop).
	const line1Vars = {
		"--hm-fs": `${inspected.mobile.fontSize}px`,
		"--hd-fs": `${inspected.desktop.fontSize}px`,
		"--hm-ls": inspected.mobile.letterSpacing,
		"--hd-ls": inspected.desktop.letterSpacing,
		"--hm-ghost": `${isCompact ? 0.9 : 0.8}px`,
		"--hd-ghost": `${isCompact ? 1.15 : 1}px`,
		"--hm-full": `${isCompact ? 1.05 : 1}px`,
		"--hd-full": `${isCompact ? 1.15 : 1}px`,
		"--hm-mt": `${scaleOverflow(inspected.mobile.fontSize, scaleY)}px`,
		"--hd-mt": `${scaleOverflow(inspected.desktop.fontSize, scaleY)}px`,
	} as CSSProperties;
	const line2Vars = {
		"--hm-fs": `${trusted.mobile.fontSize}px`,
		"--hd-fs": `${trusted.desktop.fontSize}px`,
		"--hm-ls": trusted.mobile.letterSpacing,
		"--hd-ls": trusted.desktop.letterSpacing,
		"--hm-ghost": `${isCompact ? 1.1 : 1}px`,
		"--hd-ghost": `${isCompact ? 1.55 : 1.4}px`,
		"--hm-mb": `${scaleOverflow(trusted.mobile.fontSize, scaleY)}px`,
		"--hd-mb": `${scaleOverflow(trusted.desktop.fontSize, scaleY)}px`,
	} as CSSProperties;

	return (
		<Heading className={`flex flex-col ${alignClass}`}>
			<span className="sr-only">{srText}</span>
			{showLine1 ? (
				<span
					className={`inline-block ${RESPONSIVE_MARGIN_TOP_CLASS}`}
					style={{
						...line1Vars,
						transform: `scale(${scaleX}, ${scaleY})`,
						transformOrigin: `${xOrigin} 100%`,
					}}
				>
					<MaskSweepLine
						mode="erase"
						ghostClassName={`${RESPONSIVE_WORD_CLASS} ${RESPONSIVE_GHOST_STROKE_CLASS}`}
						fullClassName={`${RESPONSIVE_WORD_CLASS} ${RESPONSIVE_FULL_STROKE_CLASS}`}
						ghostStyle={responsiveWordStyle(outlineStyle(inspected.mobile, 1, 0.35, headlineWeight))}
						fullStyle={responsiveWordStyle(outlineStyle(inspected.mobile, 1, 1, headlineWeight))}
					>
						{text1}
					</MaskSweepLine>
				</span>
			) : null}
			{showLine2 ? (
				<span
					className={`inline-block ${RESPONSIVE_MARGIN_BOTTOM_CLASS}`}
					style={{
						...line2Vars,
						transform: `scale(${scaleX}, ${scaleY})`,
						transformOrigin: `${xOrigin} 0%`,
					}}
				>
					<MaskSweepLine
						mode="paint"
						ghostClassName={`${RESPONSIVE_WORD_CLASS} ${RESPONSIVE_GHOST_STROKE_CLASS}`}
						fullClassName={RESPONSIVE_WORD_CLASS}
						ghostStyle={responsiveWordStyle(outlineStyle(trusted.mobile, 1, 0.35, headlineWeight))}
						fullStyle={responsiveWordStyle(fillStyle(trusted.mobile, headlineWeight))}
					>
						{text2}
					</MaskSweepLine>
				</span>
			) : null}
		</Heading>
	);
}
