"use client";

import { useCallback, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useStoreSettings } from "@store/ui";

/** Dismissal is remembered for the tab session, keyed by the notice text so
 *  a new/edited notice shows again. */
const DISMISS_STORAGE_KEY = "storefront:notice-dismissed";
const DISMISS_EVENT = "storefront:notice-dismissed";

/** In-memory fallback when sessionStorage is unavailable. */
let fallbackDismissed: string | null = null;

function readDismissedText(): string | null {
	try {
		return window.sessionStorage.getItem(DISMISS_STORAGE_KEY) ?? fallbackDismissed;
	} catch {
		// Storage blocked (private mode / disabled cookies) — memory only.
		return fallbackDismissed;
	}
}

function subscribeDismissed(onChange: () => void): () => void {
	window.addEventListener(DISMISS_EVENT, onChange);
	return () => window.removeEventListener(DISMISS_EVENT, onChange);
}

export function StoreNoticeBanner() {
	const { storeNoticeEnabled, storeNoticeText } = useStoreSettings();
	const dismissedText = useSyncExternalStore(subscribeDismissed, readDismissedText, () => null);
	const isDismissed = Boolean(storeNoticeText) && dismissedText === storeNoticeText;

	const dismiss = useCallback(() => {
		try {
			window.sessionStorage.setItem(DISMISS_STORAGE_KEY, storeNoticeText);
		} catch {
			// Ignore — the in-memory fallback below still hides it for this view.
		}
		fallbackDismissed = storeNoticeText;
		window.dispatchEvent(new Event(DISMISS_EVENT));
	}, [storeNoticeText]);

	if (!storeNoticeEnabled || !storeNoticeText || isDismissed) {
		return null;
	}

	/* Dark ink on lime: white-on-lime measured ~1.4:1; ink-900 on accent-600
	   is well above the 4.5:1 AA threshold. */
	return (
		<div className="relative bg-[var(--color-accent-600)] px-4 py-2.5 pr-12 text-center text-[13px] font-medium text-[var(--color-ink-900)] sm:text-sm">
			<p className="mx-auto max-w-4xl">{storeNoticeText}</p>
			<button
				type="button"
				onClick={dismiss}
				className="absolute right-0.5 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-[var(--color-ink-800)] transition-colors hover:bg-[var(--color-ink-900)]/10 hover:text-[var(--color-ink-900)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ink-900)]"
				aria-label="Dismiss notice"
			>
				<X size={16} aria-hidden />
			</button>
		</div>
	);
}
