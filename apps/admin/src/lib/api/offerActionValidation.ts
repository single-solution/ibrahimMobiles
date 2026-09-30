import type { OfferAction } from "@store/shared";

const MAX_PERCENTAGE = 100;

/**
 * Validate the numeric value of an offer action. Pure — shared by the admin
 * offer form and the offers API routes so both reject the same inputs.
 * Returns an error message, or `null` when valid.
 */
export function validateOfferActionValue(action: Pick<OfferAction, "type" | "value"> | null | undefined): string | null {
	if (!action || action.type === "free_shipping") {
		return null;
	}
	const value = Number(action.value);
	if (!Number.isFinite(value)) {
		return "Offer value must be a number.";
	}
	if (action.type === "percentage_discount" && (value <= 0 || value > MAX_PERCENTAGE)) {
		return "Percentage discount must be greater than 0 and at most 100.";
	}
	if (value < 0) {
		return "Offer value cannot be negative.";
	}
	return null;
}
