"use client";

import { useEffect, useRef } from "react";

/**
 * `setInterval` that only ticks while the tab is visible. When a hidden tab
 * becomes visible again it fires once immediately (so badges catch up) and
 * then resumes the interval. A forgotten background tab makes no requests.
 *
 * `callback` may change between renders; the latest one is always used.
 * Pass `intervalMs = null` to pause entirely. `immediate` also runs the
 * callback once on mount (the initial fetch).
 */
export function useVisibleInterval(callback: () => void, intervalMs: number | null, options: { immediate?: boolean } = {}): void {
	const { immediate = false } = options;
	const callbackRef = useRef(callback);

	useEffect(() => {
		callbackRef.current = callback;
	}, [callback]);

	useEffect(() => {
		if (intervalMs === null) {
			return;
		}
		let timer: number | null = null;
		const stop = () => {
			if (timer !== null) {
				window.clearInterval(timer);
				timer = null;
			}
		};
		const start = () => {
			stop();
			timer = window.setInterval(() => callbackRef.current(), intervalMs);
		};
		const handleVisibility = () => {
			if (document.hidden) {
				stop();
				return;
			}
			callbackRef.current();
			start();
		};

		if (immediate) {
			callbackRef.current();
		}
		if (!document.hidden) {
			start();
		}
		document.addEventListener("visibilitychange", handleVisibility);
		return () => {
			stop();
			document.removeEventListener("visibilitychange", handleVisibility);
		};
	}, [intervalMs, immediate]);
}
