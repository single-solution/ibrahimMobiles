"use client";

import { useCallback, useEffect } from "react";

const DEFAULT_MESSAGE = "You have unsaved changes. Discard them?";

/**
 * Dirty-form guard for edit drawers and modals.
 *
 * - While `isDirty`, closing or reloading the tab shows the browser's
 *   "Leave site?" prompt (`beforeunload`).
 * - `confirmDiscard()` asks before an in-app close; it returns `true` when the
 *   form is clean or the operator confirms, so callers can write
 *   `if (!confirmDiscard()) return;` at the top of their close handler.
 */
export function useUnsavedChangesGuard(isDirty: boolean, message: string = DEFAULT_MESSAGE): { confirmDiscard: () => boolean } {
	useEffect(() => {
		if (!isDirty) {
			return;
		}
		const handleBeforeUnload = (event: BeforeUnloadEvent) => {
			event.preventDefault();
			// Legacy browsers need a returnValue to show the prompt.
			event.returnValue = "";
		};
		window.addEventListener("beforeunload", handleBeforeUnload);
		return () => window.removeEventListener("beforeunload", handleBeforeUnload);
	}, [isDirty]);

	const confirmDiscard = useCallback(() => !isDirty || window.confirm(message), [isDirty, message]);

	return { confirmDiscard };
}
