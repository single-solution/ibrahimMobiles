/**
 * Cash-on-delivery safety rules (review A12).
 *
 * COD orders cost the store real money when a customer refuses the parcel
 * (return-to-origin, "RTO": two-way courier fees and stock locked for days).
 * These pure helpers decide, at checkout, whether a COD order may be placed
 * and whether an advance must be paid by bank transfer first. They are driven
 * entirely by admin settings (Settings → Payments → COD safety):
 *
 *   - `codMaxOrderRupees`   — orders above this total can't use COD (0 = no cap).
 *   - `codAdvanceRupees`    — flat advance every COD order pays by bank transfer
 *                             before dispatch (0 = none). Wins over the percent.
 *   - `codAdvancePercent`   — advance as % of the order total (0 = none).
 *   - `rtoWarningThreshold` — a customer with at least this many RTO orders is
 *                             "flagged" (admin badge). 0 disables flagging.
 *   - `rtoRequireAdvance`   — flagged customers can only use COD when the
 *                             configured advance can be collected; with no
 *                             advance amount (or no bank details) they must pay
 *                             by bank transfer instead.
 *
 * Order flow: a COD order with no advance starts `awaiting-confirmation`
 * (staff confirm by call / WhatsApp). One with an advance starts
 * `pending-payment` with `Order.codAdvanceRupees` set; staff record the
 * advance payment and confirm it — the balance is collected in cash.
 */

import { formatCurrencyAmount } from "./storeLocale";

export interface CodSafetySettings {
	codMaxOrderRupees: number;
	codAdvanceRupees: number;
	codAdvancePercent: number;
	rtoWarningThreshold: number;
	rtoRequireAdvance: boolean;
}

/** Default hours a COD order waits for staff confirmation before it auto-cancels. */
export const DEFAULT_COD_CONFIRMATION_HOURS = 24;
/** Upper bound so a typo can't make the hold effectively permanent. */
export const MAX_COD_CONFIRMATION_HOURS = 24 * 14;

function wholeNonNegative(value: number): number {
	return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** True when the customer's RTO history crosses the admin warning threshold. */
export function isRtoFlagged(returnToOriginCount: number | undefined | null, threshold: number): boolean {
	const limit = wholeNonNegative(threshold);
	if (limit <= 0) {
		return false;
	}
	return wholeNonNegative(Number(returnToOriginCount ?? 0)) >= limit;
}

/** Configured advance for an order total: flat amount first, else percent (rounded up), capped at the total. */
export function computeCodAdvanceRupees(totalRupees: number, settings: Pick<CodSafetySettings, "codAdvanceRupees" | "codAdvancePercent">): number {
	const total = wholeNonNegative(totalRupees);
	if (total <= 0) {
		return 0;
	}
	const flat = wholeNonNegative(settings.codAdvanceRupees);
	if (flat > 0) {
		return Math.min(flat, total);
	}
	const percent = Math.min(100, Math.max(0, Number(settings.codAdvancePercent) || 0));
	if (percent <= 0) {
		return 0;
	}
	return Math.min(total, Math.ceil((total * percent) / 100));
}

export type CodCheckoutDecision =
	| { ok: true; advanceRupees: number; flagged: boolean }
	| { ok: false; reason: "over-cap" | "advance-unavailable"; message: string; flagged: boolean };

export interface CodCheckoutInput {
	totalRupees: number;
	settings: CodSafetySettings;
	returnToOriginCount?: number | null;
	/** Bank transfer details are configured, so an advance can actually be paid. */
	canCollectAdvance: boolean;
}

/**
 * Decide whether a COD order may be placed and how much advance it needs.
 * `advanceRupees === 0` → the order goes straight to `awaiting-confirmation`.
 */
export function resolveCodCheckout(input: CodCheckoutInput): CodCheckoutDecision {
	const { settings } = input;
	const total = wholeNonNegative(input.totalRupees);
	const flagged = isRtoFlagged(input.returnToOriginCount, settings.rtoWarningThreshold);

	const cap = wholeNonNegative(settings.codMaxOrderRupees);
	if (cap > 0 && total > cap) {
		return {
			ok: false,
			reason: "over-cap",
			flagged,
			message: `Cash on delivery is available on orders up to ${formatCurrencyAmount(cap)}. Please choose bank transfer for this order.`,
		};
	}

	const configuredAdvance = computeCodAdvanceRupees(total, settings);
	const mustPayAdvance = flagged && settings.rtoRequireAdvance;

	if (mustPayAdvance && (configuredAdvance <= 0 || !input.canCollectAdvance)) {
		return {
			ok: false,
			reason: "advance-unavailable",
			flagged,
			message: "Cash on delivery isn't available on your account right now. Please choose bank transfer, or message us on WhatsApp for help.",
		};
	}

	// A store-wide advance needs bank details to be payable; without them the
	// order falls back to plain COD confirmation rather than blocking checkout.
	const advanceRupees = input.canCollectAdvance ? configuredAdvance : 0;
	return { ok: true, advanceRupees, flagged };
}

/** Clamp the admin `codConfirmationHours` setting; 0 disables auto-expiry. */
export function resolveCodConfirmationHours(raw: number): number {
	if (!Number.isFinite(raw) || raw < 0) {
		return DEFAULT_COD_CONFIRMATION_HOURS;
	}
	if (raw === 0) {
		return 0;
	}
	return Math.min(MAX_COD_CONFIRMATION_HOURS, Math.max(1, Math.floor(raw)));
}
