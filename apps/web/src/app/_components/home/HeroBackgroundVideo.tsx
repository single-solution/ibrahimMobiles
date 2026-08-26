"use client";

import { useEffect, useRef } from "react";

interface HeroBackgroundVideoProps {
	videoUrl?: string;
	opacity?: number;
}

/**
 * High-performance background video component:
 * - Automatically pauses decoding via IntersectionObserver when scrolled offscreen.
 * - Hardware-accelerated GPU layer with zero expensive runtime CSS filter passes.
 * - Outermost subtle alpha gradient mask (1.5%) to remove sharp boundary lines without blur.
 */
export function HeroBackgroundVideo({ videoUrl, opacity = 0.85 }: HeroBackgroundVideoProps) {
	const videoRef = useRef<HTMLVideoElement | null>(null);
	const containerRef = useRef<HTMLDivElement | null>(null);
	const cleanUrl = videoUrl?.trim();

	useEffect(() => {
		const video = videoRef.current;
		const container = containerRef.current;
		if (!video || !container || !cleanUrl) return;

		const observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];
				if (!entry) return;
				if (entry.isIntersecting) {
					void video.play().catch(() => {
						// Autoplay handled by browser policies
					});
				} else {
					video.pause();
				}
			},
			{ threshold: 0.05 },
		);

		const handleModal = (event: Event) => {
			const customEvent = event as CustomEvent<{ open: boolean }>;
			if (customEvent.detail?.open) {
				video.pause();
			} else {
				const rect = container.getBoundingClientRect();
				if (rect.bottom > 0 && rect.top < window.innerHeight) {
					void video.play().catch(() => {});
				}
			}
		};

		window.addEventListener("storefront:video-modal", handleModal);
		observer.observe(container);
		return () => {
			window.removeEventListener("storefront:video-modal", handleModal);
			observer.disconnect();
		};
	}, [cleanUrl]);

	if (!cleanUrl) return null;

	return (
		<div
			ref={containerRef}
			className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
			aria-hidden="true"
		>
			<video
				ref={videoRef}
				src={cleanUrl}
				autoPlay
				muted
				loop
				playsInline
				preload="metadata"
				disablePictureInPicture
				disableRemotePlayback
				tabIndex={-1}
				style={{
					opacity,
				}}
				className="h-full w-full object-cover transform-gpu"
			>
				<source src={cleanUrl} type="video/mp4" />
			</video>

			{/* Soft contrast layer */}
			<div
				className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-b from-[var(--color-canvas)]/10 via-transparent to-[var(--color-canvas)]/25"
				style={{ opacity: Math.max(0.1, 1 - opacity * 0.4) }}
			/>

			{/* Bottom edge subtle feather */}
			<div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-4 md:h-6 bg-gradient-to-t from-[var(--color-canvas)] to-transparent" />
		</div>
	);
}
