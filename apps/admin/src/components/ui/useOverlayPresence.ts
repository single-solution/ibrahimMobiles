"use client";

import { useEffect, useState } from "react";

/** Time the exit animation is allowed to run before the overlay unmounts. */
const DEFAULT_EXIT_MS = 220;

interface OverlayPresence {
	/** Keep the overlay in the DOM (true through the exit animation). */
	isMounted: boolean;
	/** Apply the exit animation classes this frame. */
	isClosing: boolean;
}

/**
 * Keeps an overlay mounted for one exit animation after `isOpen` flips false,
 * so Drawer / Flyout / ConfirmDialog slide or fade out instead of vanishing.
 * Honours `prefers-reduced-motion` by unmounting immediately.
 */
export function useOverlayPresence(isOpen: boolean, exitMs: number = DEFAULT_EXIT_MS): OverlayPresence {
	const [isMounted, setIsMounted] = useState(isOpen);
	const [isClosing, setIsClosing] = useState(false);
	const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

	// Open/close transitions are applied during render (adjust state on prop
	// change) so the overlay never paints a frame in the stale state.
	if (prevIsOpen !== isOpen) {
		setPrevIsOpen(isOpen);
		if (!isOpen && isMounted) {
			if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
				setIsMounted(false);
			} else {
				setIsClosing(true);
			}
		}
	}
	// Re-opened (possibly mid-exit): cancel the exit and stay mounted.
	if (isOpen && (!isMounted || isClosing)) {
		setIsMounted(true);
		setIsClosing(false);
	}

	useEffect(() => {
		if (!isClosing) {
			return;
		}
		const exitTimer = window.setTimeout(() => {
			setIsMounted(false);
			setIsClosing(false);
		}, exitMs);
		return () => window.clearTimeout(exitTimer);
	}, [isClosing, exitMs]);

	return { isMounted, isClosing };
}
