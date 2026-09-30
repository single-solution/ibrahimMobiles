"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Play, X } from "lucide-react";

import { useStoreSettings } from "@store/ui";

import { useFocusTrap } from "@/lib/a11y/useFocusTrap";

interface HeroVideoModalProps {
	isOpen: boolean;
	onClose: () => void;
	title: string;
	videoUrl: string;
}

const noopSubscribe = () => () => {};

export function HeroVideoModal({ isOpen, onClose, title, videoUrl }: HeroVideoModalProps) {
	const tiktokUrl = useStoreSettings().socialTiktok.trim();
	// `true` on the client, `false` during SSR/hydration — portals need `document.body`.
	const isHydrated = useSyncExternalStore(
		noopSubscribe,
		() => true,
		() => false,
	);
	const dialogRef = useRef<HTMLDivElement | null>(null);
	// Keep Tab inside the dialog; restore focus to the trigger on close.
	useFocusTrap(dialogRef, isOpen && isHydrated);

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		// Notify background video to pause
		window.dispatchEvent(new CustomEvent("storefront:video-modal", { detail: { open: true } }));
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";

		function handleKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") {
				onClose();
			}
		}
		window.addEventListener("keydown", handleKeyDown);
		return () => {
			window.removeEventListener("keydown", handleKeyDown);
			document.body.style.overflow = previousOverflow;
			window.dispatchEvent(new CustomEvent("storefront:video-modal", { detail: { open: false } }));
		};
	}, [isOpen, onClose]);

	if (!isOpen || !isHydrated) {
		return null;
	}

	const trimmedUrl = videoUrl.trim();
	const isDirectVideo = trimmedUrl.endsWith(".mp4") || trimmedUrl.endsWith(".webm") || trimmedUrl.endsWith(".mov") || trimmedUrl.includes("blob:");

	const modalContent = (
		<div ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[var(--z-modal,1000)] flex items-center justify-center p-4">
			<button type="button" aria-label="Close video modal" onClick={onClose} className="absolute inset-0 bg-black/85 transition-opacity animate-sheet-fade" />
			<div className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--color-ink-200)] bg-[var(--color-surface)] shadow-2xl animate-dialog-in transform-gpu">
				{/* Header */}
				<div className="flex shrink-0 items-center justify-between border-b border-[var(--color-ink-100)] px-5 py-3.5">
					<div className="flex items-center gap-2">
						<span className="flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
						<h2 className="text-base font-bold text-[var(--color-ink-900)]">{title}</h2>
					</div>
					<button
						type="button"
						onClick={onClose}
						className="tap -mr-2 grid size-11 place-items-center rounded-full text-[var(--color-ink-500)] transition-colors hover:bg-[var(--color-ink-100)] hover:text-[var(--color-ink-900)]"
						aria-label="Close modal"
					>
						<X size={20} />
					</button>
				</div>

				{/* Video Container */}
				<div className="relative flex aspect-video w-full items-center justify-center bg-black">
					{trimmedUrl ? (
						isDirectVideo ? (
							<video src={trimmedUrl} controls autoPlay playsInline preload="auto" className="h-full w-full object-contain transform-gpu" />
						) : (
							<iframe
								src={trimmedUrl}
								title={title}
								allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
								allowFullScreen
								className="h-full w-full border-0"
							/>
						)
					) : (
						<div className="flex flex-col items-center justify-center p-8 text-center text-white/80">
							<div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-white/10 backdrop-blur-sm">
								<Play className="h-8 w-8 translate-x-0.5 text-emerald-400" />
							</div>
							<h3 className="text-lg font-semibold text-white">Video Preview Coming Soon</h3>
							<p className="mt-1.5 max-w-md text-xs text-white/60">
								The video for &quot;{title}&quot; is currently being updated in the store admin. Check back shortly{tiktokUrl ? " or visit our official TikTok store!" : "."}
							</p>
							{tiktokUrl ? (
								<a
									href={tiktokUrl}
									target="_blank"
									rel="noopener noreferrer"
									className="mt-5 inline-flex items-center gap-2 rounded-full bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 transition-all hover:bg-emerald-400 hover:shadow-lg hover:shadow-emerald-500/20"
								>
									Watch on TikTok
									<ExternalLink size={14} />
								</a>
							) : null}
						</div>
					)}
				</div>
			</div>
		</div>
	);

	return createPortal(modalContent, document.body);
}
