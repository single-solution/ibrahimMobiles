"use client";

import { useState, type CSSProperties } from "react";
import { Camera, PlayCircle, ShieldCheck } from "lucide-react";

import { formatWarrantyPeriod, parseYouTubeId, resolveWarrantyDays, toYouTubeEmbedUrl, type Product } from "@store/shared";

import { GradeBadge } from "@/components/shared/GradeBadge";
import { StructuredContentFull } from "@/components/shared/StructuredContent";
import { useSelectedVariantId } from "@/components/shared/VariantContext";
import { useGrade } from "@/lib/core/storefrontReferenceContext";

/**
 * Per-grade detail strip beneath a product's variants (notes, warranty, inspection video).
 */
interface GradeShowcaseProps {
	product: Product;
	/** `responsive` renders one DOM tree that switches from the compact
	 *  (mobile) card to the two-column desktop panel at `md`. */
	variant?: "mobile" | "desktop" | "responsive";
	className?: string;
}

export function GradeShowcase({ product, variant = "desktop", className = "" }: GradeShowcaseProps) {
	const selectedVariantId = useSelectedVariantId();
	const variants = product.variants;
	const selected = variants.find((candidate) => candidate.id === selectedVariantId) ?? null;
	const descriptor = useGrade(product.categorySlug, selected?.gradeSlug ?? "");

	if (!selected?.id || !descriptor) {
		return null;
	}

	/* Fallback hex is `--color-ink-700` so missing-data grades still stay
     inside the palette. */
	const accentColor = descriptor.color || "#1a3f44";
	const accentSoftBackground = `${hexToRgba(accentColor, 0.1)}`;
	const warrantyBody = `${formatWarrantyPeriod(resolveWarrantyDays(selected))} warranty · 15-day moneyback guarantee.`;

	if (variant === "responsive") {
		return (
			// No `.app-section` here: its unlayered margin rules would beat the
			// `md:` utilities. Wrapper divs carry `md:hidden` for the same reason
			// (`.app-section-eyebrow` sets `display` unlayered).
			<section className={`cv-auto md:mt-16 ${className}`}>
				<div className="md:hidden">
					<div className="app-section-eyebrow flex items-center justify-between gap-2">
						<span>Grade · {descriptor.label}</span>
					</div>
				</div>
				<div
					className="overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-8 md:rounded-[var(--radius-xl)] md:p-8"
					style={{ "--grade-soft-bg": accentSoftBackground } as CSSProperties}
				>
					<VideoFrame label={descriptor.label} accentColor={accentColor} videoUrl={descriptor.video} layout="responsive" />
					<div className="space-y-3 bg-[var(--grade-soft-bg)] p-3.5 md:space-y-0 md:bg-transparent md:p-0">
						<div className="hidden items-center gap-3 md:flex">
							<GradeBadge categorySlug={product.categorySlug} gradeSlug={selected.gradeSlug} size="md" />
							<div>
								<p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--color-ink-500)]">Selected grade</p>
								<p className="text-2xl font-semibold leading-tight tracking-tight text-[var(--color-ink-900)]">{descriptor.label}</p>
							</div>
						</div>
						<StructuredContentFull
							content={descriptor.content}
							fallback={descriptor.notes}
							iconColor={accentColor}
							iconSize={14}
							iconSizeClass="size-[13px] md:size-[14px]"
							className="max-w-prose text-[13px] leading-snug text-[var(--color-ink-700)] md:mt-4 md:text-base md:leading-relaxed"
							bulletItemClassName="max-w-prose text-[12.5px] text-[var(--color-ink-700)] md:text-[13.5px]"
						/>
						<div className="md:mt-5 md:grid md:grid-cols-1 md:gap-2.5">
							<GradeBullet icon={<ShieldCheck size={14} />} title="Warranty on this unit" body={warrantyBody} />
						</div>
					</div>
				</div>
			</section>
		);
	}

	if (variant === "mobile") {
		return (
			<section className={`app-section cv-auto ${className}`}>
				<div className="app-section-eyebrow flex items-center justify-between gap-2">
					<span>Grade · {descriptor.label}</span>
				</div>
				{/* Concentric: inner GradeBullet --radius-md (8) + p-3.5 (14)
            content gutter → outer 22 ≈ --radius-2xl (24, within 2px). */}
				<div className="overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)]">
					<VideoFrame label={descriptor.label} accentColor={accentColor} videoUrl={descriptor.video} layout="compact" />
					<div className="space-y-3 p-3.5" style={{ backgroundColor: accentSoftBackground }}>
						<StructuredContentFull
							content={descriptor.content}
							fallback={descriptor.notes}
							iconColor={accentColor}
							iconSize={13}
							iconSizeClass="size-[13px]"
							className="max-w-prose text-[13px] leading-snug text-[var(--color-ink-700)]"
							bulletItemClassName="max-w-prose text-[12.5px] text-[var(--color-ink-700)]"
						/>
						<GradeBullet icon={<ShieldCheck size={13} />} title="Warranty on this unit" body={warrantyBody} />
					</div>
				</div>
			</section>
		);
	}

	return (
		<section
			className={`cv-auto mt-16 grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-8 rounded-[var(--radius-xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-8 ${className}`}
		>
			<VideoFrame label={descriptor.label} accentColor={accentColor} videoUrl={descriptor.video} layout="full" />
			<div>
				<div className="flex items-center gap-3">
					<GradeBadge categorySlug={product.categorySlug} gradeSlug={selected.gradeSlug} size="md" />
					<div>
						<p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--color-ink-500)]">Selected grade</p>
						<p className="text-2xl font-semibold leading-tight tracking-tight text-[var(--color-ink-900)]">{descriptor.label}</p>
					</div>
				</div>
				<StructuredContentFull
					content={descriptor.content}
					fallback={descriptor.notes}
					iconColor={accentColor}
					iconSize={14}
					iconSizeClass="size-[14px]"
					className="mt-4 max-w-prose text-base leading-relaxed text-[var(--color-ink-700)]"
					bulletItemClassName="max-w-prose text-[13.5px] text-[var(--color-ink-700)]"
				/>
				<div className="mt-5 grid grid-cols-1 gap-2.5">
					<GradeBullet icon={<ShieldCheck size={14} />} title="Warranty on this unit" body={warrantyBody} />
				</div>
			</div>
		</section>
	);
}

type VideoFrameLayout = "compact" | "full" | "responsive";

const VIDEO_FRAME_CLASS: Record<VideoFrameLayout, string> = {
	compact: "aspect-video w-full",
	full: "aspect-[4/3] rounded-[var(--radius-lg)]",
	responsive: "aspect-video w-full md:aspect-[4/3] md:rounded-[var(--radius-lg)]",
};

interface VideoFrameProps {
	label: string;
	accentColor: string;
	videoUrl?: string;
	layout: VideoFrameLayout;
}

function VideoFrame({ label, accentColor, videoUrl, layout }: VideoFrameProps) {
	const youTubeId = parseYouTubeId(videoUrl);
	const embedUrl = youTubeId ? toYouTubeEmbedUrl(videoUrl) : null;
	const isCompact = layout === "compact";
	return (
		<div className={`relative overflow-hidden bg-[var(--color-ink-900)] ${VIDEO_FRAME_CLASS[layout]}`}>
			{embedUrl && youTubeId ? (
				<YouTubeFacade videoId={youTubeId} embedUrl={embedUrl} title={`${label} inspection video`} />
			) : videoUrl ? (
				<video src={videoUrl} controls preload="none" className="absolute inset-0 size-full object-cover" />
			) : (
				<>
					<div
						aria-hidden
						className="absolute inset-0 opacity-40"
						style={{
							backgroundImage:
								"radial-gradient(circle at 30% 30%, var(--color-on-dark-20), transparent 55%), radial-gradient(circle at 70% 70%, var(--color-on-dark-10), transparent 55%)",
						}}
					/>
					<div
						aria-hidden
						className="absolute inset-0"
						style={{
							backgroundImage:
								"linear-gradient(135deg, var(--color-on-dark-05) 0 1px, transparent 1px 14px), linear-gradient(45deg, var(--color-on-dark-05) 0 1px, transparent 1px 14px)",
						}}
					/>
					<div className="absolute inset-0 flex flex-col justify-between p-4 text-[var(--color-on-dark)]">
						<div className="flex items-center justify-between">
							<span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-on-dark-25)] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em]">
								<Camera size={11} />
								Sample inspection
							</span>
							<span
								className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--color-on-dark)]"
								style={{ backgroundColor: accentColor }}
							>
								{label}
							</span>
						</div>
						<div className="flex items-center justify-between gap-3">
							<div className="flex items-center gap-2 text-[11px] text-[var(--color-on-dark-soft)]">
								<span className="size-1.5 animate-pulse rounded-full bg-[var(--color-danger-400)]" />
								REC · 00:14
							</div>
							<span className="text-[10px] uppercase tracking-[0.2em] text-[var(--color-on-dark-muted)]">In-store · Inspection</span>
						</div>
					</div>
					{/* Decorative: there is no video to play for this grade, so this
					    is not a button (a focusable control that does nothing). */}
					<div aria-hidden className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
						<span className="grid place-items-center rounded-full bg-[var(--color-on-dark-15)] p-3 text-[var(--color-on-dark)]">
							<PlayCircle className={layout === "responsive" ? "size-8 md:size-11" : isCompact ? "size-8" : "size-11"} strokeWidth={1.6} />
						</span>
					</div>
				</>
			)}
		</div>
	);
}

/**
 * Click-to-load YouTube facade. The real player (~500 KB of JS + an extra
 * origin) only mounts once the visitor asks for it; until then we paint the
 * static `hqdefault` thumbnail and a play button.
 */
function YouTubeFacade({ videoId, embedUrl, title }: { videoId: string; embedUrl: string; title: string }) {
	const [isActive, setIsActive] = useState(false);

	if (isActive) {
		const src = `${embedUrl}${embedUrl.includes("?") ? "&" : "?"}autoplay=1`;
		return (
			<iframe
				src={src}
				title={title}
				referrerPolicy="strict-origin-when-cross-origin"
				allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
				allowFullScreen
				className="absolute inset-0 size-full"
			/>
		);
	}

	return (
		<button
			type="button"
			onClick={() => setIsActive(true)}
			aria-label={`Play ${title}`}
			className="group absolute inset-0 size-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-on-dark)]"
		>
			{/* eslint-disable-next-line @next/next/no-img-element -- tiny third-party thumbnail, no optimizer (images.unoptimized) */}
			<img
				src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
				alt=""
				loading="lazy"
				decoding="async"
				width={480}
				height={360}
				className="absolute inset-0 size-full object-cover"
			/>
			<span aria-hidden className="absolute inset-0 bg-[var(--color-ink-900)]/25 transition-colors group-hover:bg-[var(--color-ink-900)]/10" />
			<span
				aria-hidden
				className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[var(--color-ink-900)]/75 text-[var(--color-on-dark)] transition-transform group-hover:scale-105"
			>
				<PlayCircle size={36} strokeWidth={1.6} />
			</span>
		</button>
	);
}

interface GradeBulletProps {
	icon: React.ReactNode;
	title: string;
	body: string;
}

function GradeBullet({ icon, title, body }: GradeBulletProps) {
	return (
		<div className="flex items-start gap-2.5 rounded-[var(--radius-md)] bg-[var(--color-canvas-deep)] p-3">
			<span className="mt-0.5 text-[var(--color-accent-700)]">{icon}</span>
			<div className="min-w-0 flex-1">
				<p className="text-[13px] font-semibold text-[var(--color-ink-900)]">{title}</p>
				<p className="mt-0.5 text-[12px] leading-snug text-[var(--color-ink-600)]">{body}</p>
			</div>
		</div>
	);
}

/** Convert `#rrggbb` to `rgba(r,g,b,a)` for soft background tints.
 *  Fallback is `--color-ink-700` (#1a3f44) so palette stays intact. */
function hexToRgba(hex: string, alpha: number): string {
	const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
	if (!match) {
		return `rgba(26,63,68,${alpha})`;
	}
	const num = Number.parseInt(match[1], 16);
	const r = (num >> 16) & 0xff;
	const g = (num >> 8) & 0xff;
	const b = num & 0xff;
	return `rgba(${r},${g},${b},${alpha})`;
}
