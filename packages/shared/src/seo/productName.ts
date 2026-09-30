/**
 * "Brand + model" without doubling the brand when the model name already
 * starts with it ("Google" + "Google Pixel 9" → "Google Pixel 9").
 */
export function productDisplayName(brandName: string | undefined, productName: string): string {
	const brand = (brandName ?? "").trim().replace(/\s+/g, " ");
	const name = productName.trim().replace(/\s+/g, " ");
	if (!brand) return name;
	if (name.toLowerCase() === brand.toLowerCase() || name.toLowerCase().startsWith(`${brand.toLowerCase()} `)) {
		return name;
	}
	return `${brand} ${name}`;
}
