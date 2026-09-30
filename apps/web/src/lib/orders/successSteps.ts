/**
 * "What happens next" copy on the checkout success page (pure — tested).
 * Timing text comes from store settings (`orderPrepSlaText`,
 * `courierDeliverySlaText`, `pickupReadySlaText`) and the copy follows the
 * delivery method, payment state and whether WhatsApp updates are live.
 */

export interface SuccessStepsInput {
	delivery: "courier" | "pickup";
	payment: string;
	status?: string;
	/** Customer order WhatsApp notifications are enabled AND the gateway is configured. */
	isWhatsAppUpdatesActive: boolean;
	orderPrepSlaText: string;
	courierDeliverySlaText: string;
	pickupReadySlaText: string;
	storeAddress?: string;
}

export interface SuccessStep {
	when: string;
	text: string;
	isCurrent: boolean;
}

export function buildSuccessSubtitle(isWhatsAppUpdatesActive: boolean): string {
	return isWhatsAppUpdatesActive ? "We’ll send WhatsApp updates at every step. Save your order number below." : "Track every step from your account. Save your order number below.";
}

export function buildSuccessSteps(input: SuccessStepsInput): SuccessStep[] {
	const prep = input.orderPrepSlaText.trim() || "Soon";
	const isBankTransferPending = input.payment === "bank-transfer" && input.status === "pending-payment";
	const isCodAwaitingConfirmation = input.status === "awaiting-confirmation";
	const firstStep = isBankTransferPending
		? "upload your bank transfer screenshot on the order page (or send it on WhatsApp) so we can confirm payment."
		: isCodAwaitingConfirmation
			? "we call or WhatsApp you to confirm the order, then prep it for final QC."
			: "we prep your order for final QC.";
	const updateChannel = input.isWhatsAppUpdatesActive ? "we WhatsApp you" : "your order page updates";

	const steps: SuccessStep[] = [{ when: prep, text: firstStep, isCurrent: true }];
	if (input.delivery === "pickup") {
		const ready = input.pickupReadySlaText.trim() || "Soon";
		const where = input.storeAddress?.trim() ? ` at ${input.storeAddress.trim()}` : " at our store";
		steps.push({ when: ready, text: `${updateChannel} when it's ready — collect it${where} with your order number.`, isCurrent: false });
		return steps;
	}
	steps.push({ when: "Before dispatch", text: `${updateChannel} with the courier and tracking number once it's packed.`, isCurrent: false });
	const window = input.courierDeliverySlaText.trim();
	steps.push({ when: window || "Delivery", text: "tracked courier delivers door-to-door.", isCurrent: false });
	return steps;
}
