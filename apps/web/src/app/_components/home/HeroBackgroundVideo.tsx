"use client";

import { useEffect, useRef, useState } from "react";

interface HeroBackgroundVideoProps {
	videoUrl?: string;
	opacity?: number;
}

interface NetworkInformationLike {
	saveData?: boolean;
	effectiveType?: string;
}

/** Idle-callback ceiling once the page has loaded. */
const ATTACH_IDLE_TIMEOUT_MS = 3000;
/** Fade the video in over the banner once its first frame is painting. */
const FADE_IN_MS = 600;

/**
 * Save-Data, slow networks (slow-2g / 2g / 3g) and reduced-motion users never
 * download the video — they keep the default gradient banner.
 */
function shouldSkipVideo(): boolean {
	if (typeof window === "undefined") return true;
	if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return true;
	const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
	if (connection?.saveData === true) return true;
	const type = connection?.effectiveType;
	return type === "slow-2g" || type === "2g" || type === "3g";
}

/** Resolve after `window.load` + an idle frame, so the video never competes with LCP / hydration. */
function afterLoadAndIdle(run: () => void): () => void {
	let idleHandle: number | null = null;
	let timeoutHandle: number | null = null;
	let cancelled = false;

	const scheduleIdle = () => {
		if (cancelled) return;
		if (typeof window.requestIdleCallback === "function") {
			idleHandle = window.requestIdleCallback(run, { timeout: ATTACH_IDLE_TIMEOUT_MS });
		} else {
			timeoutHandle = window.setTimeout(run, 200);
		}
	};

	if (document.readyState === "complete") {
		scheduleIdle();
	} else {
		window.addEventListener("load", scheduleIdle, { once: true });
	}

	return () => {
		cancelled = true;
		window.removeEventListener("load", scheduleIdle);
		if (idleHandle !== null) window.cancelIdleCallback(idleHandle);
		if (timeoutHandle !== null) window.clearTimeout(timeoutHandle);
	};
}

/**
 * Full-quality background video over the hero banner, loaded as lazily as
 * possible (audit #27):
 * - `preload="none"` and **no `src` in the HTML**: the source is attached only
 *   after `window.load` + idle, and only while the hero is near the viewport.
 * - Skipped entirely on Save-Data, slow-2g/2g/3g and `prefers-reduced-motion`.
 * - The default gradient banner stays visible as the backdrop until the first
 *   frame plays, then the video fades in (no black flash, no layout shift).
 * - Pauses decoding via IntersectionObserver when scrolled offscreen, and
 *   while the "How we work" video modal is open.
 */
export function HeroBackgroundVideo({ videoUrl, opacity = 0.85 }: HeroBackgroundVideoProps) {
	const videoRef = useRef<HTMLVideoElement | null>(null);
	const containerRef = useRef<HTMLDivElement | null>(null);
	const cleanUrl = videoUrl?.trim();
	const [activeSrc, setActiveSrc] = useState<string | null>(null);
	const [isPlaying, setIsPlaying] = useState(false);

	// 1. Decide whether (and when) to attach the source.
	useEffect(() => {
		const container = containerRef.current;
		if (!container || !cleanUrl || shouldSkipVideo()) return;

		let isNearViewport = false;
		let isReady = false;
		const attachIfReady = () => {
			if (isReady && isNearViewport) setActiveSrc(cleanUrl);
		};

		const observer = new IntersectionObserver(
			(entries) => {
				isNearViewport = entries[0]?.isIntersecting ?? false;
				attachIfReady();
			},
			{ rootMargin: "200px 0px" },
		);
		observer.observe(container);

		const cancelIdle = afterLoadAndIdle(() => {
			isReady = true;
			attachIfReady();
		});

		return () => {
			observer.disconnect();
			cancelIdle();
		};
	}, [cleanUrl]);

	// 2. Once attached: autoplay, pause offscreen / while the modal is open.
	useEffect(() => {
		const video = videoRef.current;
		const container = containerRef.current;
		if (!video || !container || !activeSrc) return;

		// Enforce hardware-accelerated autoplay properties at DOM level
		video.muted = true;
		video.defaultMuted = true;
		video.playsInline = true;

		const startPlayback = () => {
			const promise = video.play();
			if (promise !== undefined) {
				promise.catch(() => {
					video.muted = true;
					void video.play().catch(() => {});
				});
			}
		};

		startPlayback();

		const observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];
				if (!entry) return;
				if (entry.isIntersecting) {
					startPlayback();
				} else {
					video.pause();
				}
			},
			{ rootMargin: "200px 0px" },
		);

		const handleModal = (event: Event) => {
			const customEvent = event as CustomEvent<{ open: boolean }>;
			if (customEvent.detail?.open) {
				video.pause();
			} else {
				const rect = container.getBoundingClientRect();
				if (rect.bottom > -200 && rect.top < window.innerHeight + 200) {
					startPlayback();
				}
			}
		};

		window.addEventListener("storefront:video-modal", handleModal);
		observer.observe(container);
		return () => {
			window.removeEventListener("storefront:video-modal", handleModal);
			observer.disconnect();
		};
	}, [activeSrc]);

	if (!cleanUrl) return null;

	return (
		<div ref={containerRef} className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none" aria-hidden="true">
			{activeSrc ? (
				<video
					ref={videoRef}
					src={activeSrc}
					autoPlay
					muted
					loop
					playsInline
					preload="none"
					disablePictureInPicture
					disableRemotePlayback
					tabIndex={-1}
					onPlaying={() => setIsPlaying(true)}
					style={{
						opacity: isPlaying ? opacity : 0,
						transition: `opacity ${FADE_IN_MS}ms ease-out`,
						transform: "translateZ(0)",
					}}
					className="h-full w-full object-cover will-change-transform"
				/>
			) : null}

			{/* Soft contrast layer — only once the video is actually showing, so the default banner is untouched. */}
			{isPlaying ? (
				<>
					<div
						className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-b from-[var(--color-canvas)]/10 via-transparent to-[var(--color-canvas)]/25"
						style={{ opacity: Math.max(0.1, 1 - opacity * 0.4) }}
					/>

					{/* Bottom edge subtle feather */}
					<div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-4 md:h-6 bg-gradient-to-t from-[var(--color-canvas)] to-transparent" />
				</>
			) : null}
		</div>
	);
}
