/** Placeholder city older checkouts stored before a real City was required. */
export const LEGACY_CITY_PLACEHOLDER = "—";

interface AddressParts {
	street?: string;
	area?: string;
	city?: string;
	postalCode?: string;
}

/** "Street, Area, City, 54000" — skips empty parts and the legacy "—" city. */
export function formatOrderAddressLine(address: AddressParts | null | undefined): string {
	if (!address) return "";
	return [address.street, address.area, address.city, address.postalCode]
		.map((part) => part?.trim())
		.filter((part): part is string => Boolean(part) && part !== LEGACY_CITY_PLACEHOLDER)
		.join(", ");
}
