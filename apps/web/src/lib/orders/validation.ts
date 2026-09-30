/**
 * Pure request parsing / validation for storefront order placement.
 * No DB or framework access — unit-tested in `validation.test.ts`.
 */

import type { CustomerAddressAttributes, DeliveryMethod, PaymentMethod, VariantAttributes } from "@store/db";
import { FIELD_LIMITS, isStoreMobileNumber, isValidId, isValidationError, STORE_PHONE_EXAMPLE, validateString } from "@store/shared";

export type PlaceablePaymentMethod = Extract<PaymentMethod, "bank-transfer" | "cod">;

export const ALLOWED_DELIVERY: ReadonlyArray<DeliveryMethod> = ["pickup", "courier"];
/** Online card checkout was removed — only these can be placed. */
export const ALLOWED_PAYMENT: ReadonlyArray<PlaceablePaymentMethod> = ["bank-transfer", "cod"];

export const MAX_LINES_PER_ORDER = 20;
/** Inclusive minimum quantity per cart line — anything below is a bad-request. */
export const MIN_QUANTITY_PER_LINE = 1;
export const MAX_QUANTITY_PER_LINE = 10;
/** Max length we accept for a client-supplied idempotency key. */
export const MAX_IDEMPOTENCY_KEY_CHARS = 80;
/** Inclusive minimum length for the customer's full name on checkout. */
export const MIN_NAME_CHARS = 2;
/** Inclusive minimum length for a customer phone number — short enough to
 *  accept landline-style sequences while rejecting obvious typos. */
export const MIN_PHONE_CHARS = 7;
/** Inclusive minimum length for the courier city. */
export const MIN_CITY_CHARS = 2;
/** Placeholder stored when a customer has never given a city. */
export const DEFAULT_CUSTOMER_CITY = "—";

export interface OrderItemBody {
	productId?: unknown;
	variantId?: unknown;
	quantity?: unknown;
	gradeSlug?: unknown;
	attributes?: unknown;
	appliedOfferId?: unknown;
	appliedOfferLockedAt?: unknown;
}

export interface AddressBody {
	recipientName?: unknown;
	/** Optional recipient mobile when someone else receives the parcel; defaults to the account phone. */
	phoneNumber?: unknown;
	area?: unknown;
	street?: unknown;
	city?: unknown;
	postalCode?: unknown;
}

export interface OrderBody {
	customer?: { name?: unknown };
	items?: unknown;
	delivery?: unknown;
	payment?: unknown;
	address?: AddressBody;
	loyalty?: {
		redeemPoints?: unknown;
	};
	idempotencyKey?: unknown;
}

export interface ValidatedLine {
	productId: string;
	variantId: string;
	quantity: number;
	gradeSlug: string;
	attributes: Record<string, string | string[]>;
	appliedOfferId?: string;
	appliedOfferLockedAt?: Date;
}

export type ValidationFailure = { error: string };

export const isDeliveryMethod = (value: unknown): value is DeliveryMethod => typeof value === "string" && (ALLOWED_DELIVERY as readonly string[]).includes(value);
export const isPaymentMethod = (value: unknown): value is PlaceablePaymentMethod => typeof value === "string" && (ALLOWED_PAYMENT as readonly string[]).includes(value);

/** Trimmed, length-capped idempotency key, or undefined when missing/blank. */
export function parseIdempotencyKey(raw: unknown): string | undefined {
	return typeof raw === "string" && raw.trim().length > 0 ? raw.trim().slice(0, MAX_IDEMPOTENCY_KEY_CHARS) : undefined;
}

/**
 * Validate cart lines and merge duplicates by product+variant so the same
 * variant sent across two lines is validated (and reserved) against one
 * combined quantity — otherwise two qty-1 lines could each pass a "1 in
 * stock" check and oversell.
 */
export function parseOrderLines(items: unknown): { lines: ValidatedLine[]; productIds: string[] } | ValidationFailure {
	if (!Array.isArray(items) || items.length === 0) {
		return { error: "Cart cannot be empty." };
	}
	if (items.length > MAX_LINES_PER_ORDER) {
		return { error: `Cart cannot contain more than ${MAX_LINES_PER_ORDER} lines.` };
	}

	const productIds = new Set<string>();
	const mergedLines = new Map<string, ValidatedLine>();
	for (const raw of items) {
		// Each element is a freshly-parsed JSON value — typed through the
		// all-`unknown` `OrderItemBody` shape and validated field by field.
		const line = (raw ?? {}) as OrderItemBody;
		if (!isValidId(line.productId)) {
			return { error: "Each item must include a valid productId." };
		}
		if (!isValidId(line.variantId)) {
			return { error: "Each item must include a valid variantId." };
		}
		const quantity = typeof line.quantity === "number" ? line.quantity : Number(line.quantity);
		if (!Number.isFinite(quantity) || quantity < MIN_QUANTITY_PER_LINE) {
			return { error: `Item quantity must be at least ${MIN_QUANTITY_PER_LINE}.` };
		}
		const key = `${line.productId}:${line.variantId}`;
		const existing = mergedLines.get(key);
		const combined = (existing?.quantity ?? 0) + Math.floor(quantity);
		if (combined > MAX_QUANTITY_PER_LINE) {
			return { error: `Quantity per line cannot exceed ${MAX_QUANTITY_PER_LINE}.` };
		}
		const appliedOfferId = typeof line.appliedOfferId === "string" && isValidId(line.appliedOfferId) ? line.appliedOfferId : existing?.appliedOfferId;
		let appliedOfferLockedAt: Date | undefined = existing?.appliedOfferLockedAt;
		if (typeof line.appliedOfferLockedAt === "string" && line.appliedOfferLockedAt.trim().length > 0) {
			const parsedLock = new Date(line.appliedOfferLockedAt);
			if (!Number.isNaN(parsedLock.getTime())) {
				appliedOfferLockedAt = parsedLock;
			}
		}
		const gradeSlug = typeof line.gradeSlug === "string" ? line.gradeSlug : (existing?.gradeSlug ?? "");
		const attributes =
			line.attributes && typeof line.attributes === "object" && !Array.isArray(line.attributes)
				? (line.attributes as Record<string, string | string[]>)
				: (existing?.attributes ?? {});
		productIds.add(line.productId);
		mergedLines.set(key, {
			productId: line.productId,
			variantId: line.variantId,
			quantity: combined,
			gradeSlug,
			attributes,
			appliedOfferId,
			appliedOfferLockedAt,
		});
	}
	return { lines: Array.from(mergedLines.values()), productIds: Array.from(productIds) };
}

/** Whole points requested for redemption (0 when off), or an error for negatives / junk. */
export function parseRedeemPoints(raw: unknown): number | ValidationFailure {
	const requested = Number(raw ?? 0);
	if (!Number.isFinite(requested) || requested < 0) {
		return { error: "Redeemed points must be a positive number." };
	}
	return requested ? Math.floor(requested) : 0;
}

export interface ResolvedAddressValue {
	recipientName: string;
	phoneNumber: string;
	city: string;
	area?: string;
	street?: string;
	postalCode?: string;
}

export interface AddressFallbacks {
	fallbackName: string;
	fallbackPhone: string;
	/** Profile city — used only when the client omits `city` (older cached checkout). */
	fallbackCity: string;
}

function optionalField(value: unknown, label: string, max: number): string | undefined | ValidationFailure {
	if (typeof value !== "string" || value.trim().length === 0) {
		return undefined;
	}
	return validateString(value, { label, max, required: false });
}

/** Courier address — recipient, street and city required; area/postal code optional. */
export function parseAddress(input: AddressBody | undefined, fallbacks: AddressFallbacks): { value: ResolvedAddressValue } | ValidationFailure {
	if (!input) {
		return { error: "Delivery address is required for courier orders." };
	}
	const recipient = validateString(input.recipientName || fallbacks.fallbackName, {
		label: "Recipient name",
		min: 2,
		max: FIELD_LIMITS.recipientName,
	});
	if (isValidationError(recipient)) {
		return recipient;
	}

	const area = optionalField(input.area, "Area", FIELD_LIMITS.addressArea);
	if (isValidationError(area)) {
		return area;
	}
	const street = optionalField(input.street, "Street", FIELD_LIMITS.addressStreet);
	if (isValidationError(street)) {
		return street;
	}
	const postalCode = optionalField(input.postalCode, "Postal code", FIELD_LIMITS.postalCode);
	if (isValidationError(postalCode)) {
		return postalCode;
	}

	let recipientPhone = fallbacks.fallbackPhone;
	if (typeof input.phoneNumber === "string" && input.phoneNumber.trim().length > 0) {
		const candidate = input.phoneNumber.trim().slice(0, FIELD_LIMITS.phoneNumber);
		if (!isStoreMobileNumber(candidate)) {
			return { error: `Recipient phone must be a valid mobile number (e.g. ${STORE_PHONE_EXAMPLE}).` };
		}
		recipientPhone = candidate;
	}

	if (!street || street.length < 2) {
		return { error: "Street address is required for courier delivery (at least 2 characters)." };
	}

	const submittedCity = typeof input.city === "string" && input.city.trim().length > 0 ? input.city : undefined;
	const profileCity = fallbacks.fallbackCity && fallbacks.fallbackCity !== DEFAULT_CUSTOMER_CITY ? fallbacks.fallbackCity : undefined;
	const cityInput = submittedCity ?? profileCity;
	if (!cityInput) {
		return { error: "City is required for courier delivery." };
	}
	const city = validateString(cityInput, { label: "City", min: MIN_CITY_CHARS, max: FIELD_LIMITS.city });
	if (isValidationError(city)) {
		return city;
	}

	return {
		value: {
			recipientName: recipient,
			phoneNumber: recipientPhone,
			city,
			area,
			street,
			postalCode,
		},
	};
}

/** Profile city, trimmed and capped; the "—" placeholder when unset. */
export function resolveCustomerCity(city: string | undefined): string {
	const trimmed = city?.trim();
	if (!trimmed || trimmed === DEFAULT_CUSTOMER_CITY) {
		return DEFAULT_CUSTOMER_CITY;
	}
	return trimmed.slice(0, FIELD_LIMITS.city);
}

/** Replace the default (or first) saved address with the checkout address and make it the default. */
export function mergeCheckoutAddress(addresses: CustomerAddressAttributes[], checkoutAddress: ResolvedAddressValue): CustomerAddressAttributes[] {
	const nextAddress: CustomerAddressAttributes = {
		...checkoutAddress,
		label: "Checkout",
		isDefault: true,
	};
	if (addresses.length === 0) {
		return [nextAddress];
	}
	// Picked one of the saved addresses (same street + city): update it in
	// place, keep its label and make it the default instead of overwriting
	// the current default with a copy.
	const sameKey = (address: Pick<CustomerAddressAttributes, "street" | "city">) => `${(address.street ?? "").trim().toLowerCase()}|${address.city.trim().toLowerCase()}`;
	const matchIndex = addresses.findIndex((address) => sameKey(address) === sameKey(checkoutAddress));
	if (matchIndex >= 0) {
		return addresses.map((address, index) =>
			index === matchIndex ? { ...address, ...checkoutAddress, label: address.label ?? "Checkout", isDefault: true } : { ...address, isDefault: false },
		);
	}
	const defaultIndex = addresses.findIndex((address) => address.isDefault);
	const replaceIndex = defaultIndex >= 0 ? defaultIndex : 0;
	return addresses.map((address, index) =>
		index === replaceIndex
			? nextAddress
			: {
					...address,
					isDefault: false,
				},
	);
}

/**
 * Human-readable variant summary for the order item — admins read this in
 * the order list, customers see it on their receipt.
 */
export function buildVariantSummary(variant: Pick<VariantAttributes, "attributes" | "gradeSlug">): string {
	const parts: string[] = [];
	const attributes = variant.attributes ?? {};
	for (const value of Object.values(attributes)) {
		if (typeof value === "string" && value.trim().length > 0) {
			parts.push(value);
		}
	}
	if (variant.gradeSlug) {
		parts.push(humaniseSlug(variant.gradeSlug));
	}
	return parts.join(" · ").slice(0, FIELD_LIMITS.shortText);
}

export function humaniseSlug(slug: string): string {
	if (!slug) {
		return slug;
	}
	return slug
		.split("-")
		.map((segment) => (segment.length === 0 ? segment : segment[0].toUpperCase() + segment.slice(1)))
		.join(" ");
}
