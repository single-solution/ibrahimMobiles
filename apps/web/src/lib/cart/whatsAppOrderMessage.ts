/**
 * Prefilled WhatsApp message for ordering by chat when sign-in (OTP) fails
 * (pure — tested). Lists each cart line with quantity, options and price so
 * staff can place the order manually. Prices are indicative; staff confirm.
 */

import { formatPrice } from "@store/shared";

export interface WhatsAppOrderLine {
	productName: string;
	quantity: number;
	unitPriceRupees: number;
	attributes?: Record<string, string | string[]>;
}

const MAX_LINES = 20;

function optionSummary(attributes: WhatsAppOrderLine["attributes"]): string {
	if (!attributes) {
		return "";
	}
	return Object.values(attributes)
		.flatMap((value) => (Array.isArray(value) ? value : [value]))
		.map((value) => value.trim())
		.filter(Boolean)
		.join(", ");
}

export function buildWhatsAppOrderMessage(lines: readonly WhatsAppOrderLine[], brand: string): string {
	const shown = lines.slice(0, MAX_LINES);
	const subtotal = lines.reduce((sum, line) => sum + line.unitPriceRupees * line.quantity, 0);
	const body = shown.map((line) => {
		const options = optionSummary(line.attributes);
		return `• ${line.quantity} × ${line.productName}${options ? ` (${options})` : ""} — ${formatPrice(line.unitPriceRupees * line.quantity)}`;
	});
	if (lines.length > shown.length) {
		body.push(`• …and ${lines.length - shown.length} more`);
	}
	const greeting = brand.trim()
		? `Salam ${brand.trim()}! I couldn't get the sign-in code, so I'd like to order on WhatsApp:`
		: "Salam! I couldn't get the sign-in code, so I'd like to order on WhatsApp:";
	return [greeting, "", ...body, "", `Cart total: ${formatPrice(subtotal)} (before delivery)`, "My name and delivery address:"].join("\n");
}
