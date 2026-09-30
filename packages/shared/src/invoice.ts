/**
 * Invoice / receipt view model shared by the admin invoice and the
 * customer's printable receipt (pure — tested). Everything customer-visible
 * comes from the order's placement snapshots and store settings: warranty
 * per line (`warrantyDays`, "No warranty" when 0), payment label, pickup
 * vs courier recipient, `placedAt`, redeemed points and store branding.
 */

import { orderPaymentToCheckoutId, type OrderPaymentMethod } from "./checkout/paymentInstructions";
import { getPaymentMethodLabel } from "./constants";
import { formatPrice } from "./formatters";
import { LOYALTY_PROGRAM_NAME, pointsToRupees } from "./loyalty";
import { isLocalPublicSiteUrlFallback, resolvePublicSiteUrl } from "./publicSiteUrl";
import type { StoreSettings } from "./storeSettings";
import { formatWarrantyPeriod } from "./warranty";

/** Placeholder city older checkouts stored before a real City was required. */
const LEGACY_CITY_PLACEHOLDER = "—";

export interface InvoiceOrderInput {
	orderNumber: string;
	placedAt?: Date | string;
	createdAt?: Date | string;
	status: string;
	payment: string;
	delivery: string;
	customerSnapshot?: { name?: string; phoneNumber?: string; city?: string };
	address?: { recipientName?: string; phoneNumber?: string; street?: string; area?: string; city?: string; postalCode?: string };
	items: ReadonlyArray<{
		productName: string;
		variantSummary?: string;
		unitPriceRupees: number;
		quantity: number;
		warrantyDays?: number;
		gradeLabel?: string;
		serials?: readonly string[];
	}>;
	totals: { subtotalRupees: number; shippingRupees: number; discountRupees: number; paymentSurchargeRupees?: number; totalRupees: number };
	pointsRedeemed?: number;
}

export interface InvoiceLine {
	name: string;
	detail: string;
	quantity: number;
	unitPrice: string;
	lineTotal: string;
	warranty: string;
	serials: string[];
}

export interface InvoiceTotalRow {
	label: string;
	value: string;
	isTotal?: boolean;
}

export interface InvoiceViewModel {
	orderNumber: string;
	/** ISO date the order was placed (falls back to createdAt). */
	placedAt: string;
	paymentLabel: string;
	deliveryLabel: string;
	billedTo: { heading: string; name: string; phone: string; addressLine: string };
	lines: InvoiceLine[];
	totals: InvoiceTotalRow[];
	store: { name: string; tagline: string; logoUrl: string; addressLines: string[]; contact: string[]; siteHost: string };
}

export function formatInvoiceAddressLine(address: InvoiceOrderInput["address"]): string {
	if (!address) {
		return "";
	}
	return [address.street, address.area, address.city, address.postalCode]
		.map((part) => part?.trim())
		.filter((part): part is string => Boolean(part) && part !== LEGACY_CITY_PLACEHOLDER)
		.join(", ");
}

function toIso(value: Date | string | undefined): string {
	if (!value) {
		return "";
	}
	const date = value instanceof Date ? value : new Date(value);
	return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/** Warranty cell: formatted period, "No warranty" for 0, "—" for legacy lines without a snapshot. */
export function invoiceWarrantyLabel(warrantyDays: number | undefined): string {
	return typeof warrantyDays === "number" && Number.isFinite(warrantyDays) ? formatWarrantyPeriod(warrantyDays) : "—";
}

type InvoiceSettings = Pick<
	StoreSettings,
	"siteName" | "siteTagline" | "brandLogoLight" | "storeAddressLine1" | "storeAddressLine2" | "supportPhone" | "supportEmail" | "whatsappNumber" | "publicSiteUrl"
>;

export function buildInvoiceViewModel(order: InvoiceOrderInput, settings: InvoiceSettings): InvoiceViewModel {
	const isPickup = order.delivery === "pickup";
	const snapshot = order.customerSnapshot ?? {};
	const billedTo = isPickup
		? {
				heading: "Customer (store pickup)",
				name: snapshot.name?.trim() || "Customer",
				phone: snapshot.phoneNumber?.trim() ?? "",
				addressLine: snapshot.city && snapshot.city !== LEGACY_CITY_PLACEHOLDER ? snapshot.city : "",
			}
		: {
				heading: "Deliver to",
				name: order.address?.recipientName?.trim() || snapshot.name?.trim() || "Customer",
				phone: order.address?.phoneNumber?.trim() || snapshot.phoneNumber?.trim() || "",
				addressLine: formatInvoiceAddressLine(order.address),
			};

	const totals: InvoiceTotalRow[] = [
		{ label: "Subtotal", value: formatPrice(order.totals.subtotalRupees) },
		{ label: "Delivery", value: order.totals.shippingRupees > 0 ? formatPrice(order.totals.shippingRupees) : isPickup ? "Pickup" : "Free" },
	];
	if (order.totals.discountRupees > 0) {
		totals.push({ label: "Discount", value: `−${formatPrice(order.totals.discountRupees)}` });
	}
	if ((order.totals.paymentSurchargeRupees ?? 0) > 0) {
		totals.push({ label: "Cash handling", value: `+${formatPrice(order.totals.paymentSurchargeRupees ?? 0)}` });
	}
	const pointsRedeemed = Math.max(0, Math.floor(order.pointsRedeemed ?? 0));
	if (pointsRedeemed > 0) {
		totals.push({ label: `${LOYALTY_PROGRAM_NAME} redeemed (${pointsRedeemed})`, value: `−${formatPrice(pointsToRupees(pointsRedeemed))}` });
	}
	totals.push({ label: "Total", value: formatPrice(order.totals.totalRupees), isTotal: true });

	const siteUrl = resolvePublicSiteUrl(settings.publicSiteUrl);
	const siteHost = isLocalPublicSiteUrlFallback(siteUrl) ? "" : siteUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");
	const payment = order.payment as OrderPaymentMethod;

	return {
		orderNumber: order.orderNumber,
		placedAt: toIso(order.placedAt) || toIso(order.createdAt),
		paymentLabel: getPaymentMethodLabel(orderPaymentToCheckoutId(payment) ?? order.payment),
		deliveryLabel: isPickup ? "Store pickup" : "Courier delivery",
		billedTo,
		lines: order.items.map((item) => ({
			name: item.productName,
			detail: [item.variantSummary?.trim(), item.gradeLabel && !item.variantSummary?.includes(item.gradeLabel) ? item.gradeLabel : ""].filter(Boolean).join(" · "),
			quantity: item.quantity,
			unitPrice: formatPrice(item.unitPriceRupees),
			lineTotal: formatPrice(item.unitPriceRupees * item.quantity),
			warranty: invoiceWarrantyLabel(item.warrantyDays),
			serials: (item.serials ?? []).filter((serial) => serial.trim().length > 0),
		})),
		totals,
		store: {
			name: settings.siteName.trim(),
			tagline: settings.siteTagline.trim(),
			logoUrl: settings.brandLogoLight.trim(),
			addressLines: [settings.storeAddressLine1.trim(), settings.storeAddressLine2.trim()].filter(Boolean),
			contact: [settings.supportPhone.trim(), settings.supportEmail.trim()].filter(Boolean),
			siteHost,
		},
	};
}
