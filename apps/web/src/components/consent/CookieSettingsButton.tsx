"use client";

import { openConsentPreferences } from "@/lib/consent/consentStore";

/** Footer link that reopens the consent preferences. */
export function CookieSettingsButton({ className }: { className?: string }) {
	return (
		<button type="button" onClick={openConsentPreferences} className={className}>
			Cookie settings
		</button>
	);
}
