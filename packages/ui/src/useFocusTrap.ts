"use client";

import { useEffect, type RefObject } from "react";

/** Selector for elements that can receive keyboard focus inside an overlay. */
const FOCUSABLE_SELECTOR = [
	"a[href]",
	"button:not([disabled])",
	"input:not([disabled])",
	"select:not([disabled])",
	"textarea:not([disabled])",
	'[tabindex]:not([tabindex="-1"])',
].join(",");

export interface UseFocusTrapOptions {
	/**
	 * Element to focus when the trap activates. Falls back to the first
	 * focusable descendant, else the container itself (give it `tabIndex={-1}`).
	 */
	initialFocusRef?: RefObject<HTMLElement | null>;
}

function getFocusable(container: HTMLElement): HTMLElement[] {
	return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => element.offsetParent !== null || element === document.activeElement);
}

/**
 * Pure Tab-wrapping decision. `currentIndex` is the focused element's index in
 * the focusable list (-1 when focus is on the container or outside it).
 * Returns the index to move focus to, -1 to focus the container (no focusable
 * children), or `null` to let the browser handle the Tab natively.
 */
export function nextFocusIndex(currentIndex: number, count: number, shiftKey: boolean): number | null {
	if (count <= 0) {
		return -1;
	}
	if (currentIndex < 0 || currentIndex >= count) {
		return shiftKey ? count - 1 : 0;
	}
	if (shiftKey && currentIndex === 0) {
		return count - 1;
	}
	if (!shiftKey && currentIndex === count - 1) {
		return 0;
	}
	return null;
}

/**
 * Traps Tab focus inside `containerRef` while `active`, then restores focus
 * to whatever was focused before the overlay opened. Keeps keyboard users
 * inside modal surfaces (dialogs, sheets, flyouts) instead of tabbing into
 * the inert page behind them.
 *
 * Pass `active` = the overlay's real open flag (not a presence/closing flag)
 * so focus is released the instant a close is requested. When the container
 * is rendered later (portal after hydration/mount), include those flags in
 * `active` so the effect re-runs once the node exists.
 */
export function useFocusTrap(containerRef: RefObject<HTMLElement | null>, active: boolean, options?: UseFocusTrapOptions): void {
	const initialFocusRef = options?.initialFocusRef;

	useEffect(() => {
		if (!active) {
			return;
		}
		const container = containerRef.current;
		if (!container) {
			return;
		}

		const previouslyFocused = document.activeElement as HTMLElement | null;

		// Move focus into the overlay if it isn't already there.
		if (!container.contains(document.activeElement)) {
			const preferred = initialFocusRef?.current;
			const target = preferred && container.contains(preferred) ? preferred : (getFocusable(container)[0] ?? container);
			target.focus({ preventScroll: true });
		}

		function handleKeyDown(event: KeyboardEvent) {
			if (event.key !== "Tab") {
				return;
			}
			const node = containerRef.current;
			if (!node) {
				return;
			}
			const focusable = getFocusable(node);
			const activeElement = document.activeElement as HTMLElement | null;
			const currentIndex = activeElement ? focusable.indexOf(activeElement) : -1;
			const next = nextFocusIndex(currentIndex, focusable.length, event.shiftKey);
			if (next === null) {
				return;
			}
			event.preventDefault();
			(next === -1 ? node : focusable[next]).focus({ preventScroll: true });
		}

		container.addEventListener("keydown", handleKeyDown);
		return () => {
			container.removeEventListener("keydown", handleKeyDown);
			// Restore focus only if it's still inside the (closing) overlay, so we
			// don't yank focus away from wherever the user has since clicked.
			if (previouslyFocused && container.contains(document.activeElement)) {
				previouslyFocused.focus({ preventScroll: true });
			}
		};
	}, [active, containerRef, initialFocusRef]);
}
