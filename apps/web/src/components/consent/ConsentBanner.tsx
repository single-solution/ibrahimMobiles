"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

import { ACCEPT_ALL_CONSENT, policyPath, REJECT_ALL_CONSENT, type ConsentChoice } from "@store/shared";

import { CONSENT_OPEN_EVENT, currentConsent, isConsentRequiredOnPage, saveConsent, useStoredConsent } from "@/lib/consent/consentStore";

const BUTTON_BASE = "tap focus-ring inline-flex h-10 items-center justify-center rounded-full px-4 text-[13px] font-semibold transition-colors";

/**
 * Cookie-consent banner. Fixed to the bottom (no layout shift), clears the
 * mobile tab bar + safe area, and renders only after hydration because the
 * choice lives in a cookie the static page can't read. Shown only when the
 * store requires consent (banner on + a marketing / analytics tag set).
 * Non-modal: the page stays usable; Reject is as prominent as Accept.
 */
export function ConsentBanner() {
	const stored = useStoredConsent();
	const [isReopened, setIsReopened] = useState(false);
	const [showPreferences, setShowPreferences] = useState(false);
	const [draft, setDraft] = useState<ConsentChoice>(REJECT_ALL_CONSENT);
	const titleId = useId();
	const analyticsId = useId();
	const marketingId = useId();

	useEffect(() => {
		function reopen() {
			setDraft(currentConsent());
			setShowPreferences(true);
			setIsReopened(true);
		}
		window.addEventListener(CONSENT_OPEN_EVENT, reopen);
		return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
	}, []);

	const isRequired = stored !== undefined && isConsentRequiredOnPage();
	const isOpen = isRequired && (stored === null || isReopened);
	if (!isOpen) {
		return null;
	}

	function decide(choice: ConsentChoice) {
		const previous = currentConsent();
		saveConsent(choice);
		setIsReopened(false);
		setShowPreferences(false);
		// Pixels can't be unloaded — a revoked marketing choice needs a clean page.
		if (previous.marketing && !choice.marketing) {
			window.location.reload();
		}
	}

	return (
		<div
			role="dialog"
			aria-modal="false"
			aria-labelledby={titleId}
			className="consent-banner fixed inset-x-3 z-[45] mx-auto max-w-[440px] rounded-[var(--radius-2xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-lg)] md:inset-x-auto md:left-5 md:mx-0"
		>
			<div className="flex items-start gap-3">
				<span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--color-accent-100)] text-[var(--color-accent-800)]">
					<ShieldCheck size={16} aria-hidden />
				</span>
				<div className="min-w-0">
					<h2 id={titleId} className="text-[14px] font-semibold text-[var(--color-ink-900)]">
						Your privacy choices
					</h2>
					<p className="mt-1 text-[12.5px] leading-snug text-[var(--color-ink-600)]">
						We use essential storage to run the store. With your OK we also use analytics and advertising cookies to measure and improve our marketing.{" "}
						<Link href={policyPath("privacy")} className="font-medium text-[var(--color-accent-700)] underline">
							Privacy policy
						</Link>
					</p>
				</div>
			</div>

			{showPreferences ? (
				<fieldset className="mt-3 space-y-2 rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] p-3">
					<legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">Preferences</legend>
					<p className="text-[12px] text-[var(--color-ink-500)]">Essential — always on (sign-in, cart, wishlist, this choice, anonymous store statistics).</p>
					<label htmlFor={analyticsId} className="flex items-start gap-2.5 text-[13px] text-[var(--color-ink-800)]">
						<input
							id={analyticsId}
							type="checkbox"
							checked={draft.analytics}
							onChange={(event) => setDraft((current) => ({ ...current, analytics: event.target.checked }))}
							className="mt-0.5 size-4 accent-[var(--color-accent-600)]"
						/>
						<span>
							<span className="font-semibold">Analytics</span> — Google Analytics / Tag Manager measurement.
						</span>
					</label>
					<label htmlFor={marketingId} className="flex items-start gap-2.5 text-[13px] text-[var(--color-ink-800)]">
						<input
							id={marketingId}
							type="checkbox"
							checked={draft.marketing}
							onChange={(event) => setDraft((current) => ({ ...current, marketing: event.target.checked }))}
							className="mt-0.5 size-4 accent-[var(--color-accent-600)]"
						/>
						<span>
							<span className="font-semibold">Marketing</span> — Meta and TikTok pixels, Google ads measurement.
						</span>
					</label>
				</fieldset>
			) : null}

			<div className="mt-3 grid grid-cols-2 gap-2">
				<button
					type="button"
					onClick={() => decide(REJECT_ALL_CONSENT)}
					className={`${BUTTON_BASE} border border-[var(--color-ink-200)] bg-[var(--color-surface)] text-[var(--color-ink-900)] hover:border-[var(--color-ink-400)]`}
				>
					Reject all
				</button>
				<button
					type="button"
					onClick={() => decide(ACCEPT_ALL_CONSENT)}
					className={`${BUTTON_BASE} bg-[var(--color-ink-900)] text-[var(--color-canvas)] hover:bg-[var(--color-ink-800)]`}
				>
					Accept all
				</button>
				{showPreferences ? (
					<button
						type="button"
						onClick={() => decide(draft)}
						className={`${BUTTON_BASE} col-span-2 bg-[var(--color-accent-500)] text-[var(--color-ink-900)] hover:bg-[var(--color-accent-600)]`}
					>
						Save choices
					</button>
				) : (
					<button
						type="button"
						onClick={() => {
							setDraft(currentConsent());
							setShowPreferences(true);
						}}
						className="col-span-2 text-[12.5px] font-semibold text-[var(--color-accent-700)] underline-offset-2 hover:underline"
					>
						Preferences
					</button>
				)}
			</div>
		</div>
	);
}
