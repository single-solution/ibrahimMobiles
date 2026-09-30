import { productDisplayName } from "./productName";

/**
 * Descriptive product image alt text: brand + model + variant attributes +
 * grade (+ photo position for galleries). Staff-authored alt wins when it
 * says more than the bare product name.
 */

export interface ProductImageAltInput {
	brandName: string;
	productName: string;
	/** Admin-entered alt on the stored image. */
	storedAlt?: string;
	gradeLabel?: string;
	attributeLabels?: ReadonlyArray<string>;
	/** 0-based position in the gallery. */
	index?: number;
	total?: number;
}

const ALT_MAX = 125;

export function buildProductImageAlt(input: ProductImageAltInput): string {
	const base = productDisplayName(input.brandName, input.productName);
	const stored = input.storedAlt?.trim();
	const storedIsGeneric = !stored || stored.toLowerCase() === base.toLowerCase() || stored.toLowerCase() === input.productName.trim().toLowerCase();
	const details = [
		...(input.attributeLabels ?? [])
			.map((label) => label.trim())
			.filter(Boolean)
			.slice(0, 3),
	];
	if (input.gradeLabel?.trim()) {
		details.push(`${input.gradeLabel.trim()} condition`);
	}
	let alt = storedIsGeneric ? base : stored!;
	if (storedIsGeneric && details.length > 0) {
		alt = `${base}, ${details.join(", ")}`;
	}
	if (typeof input.index === "number" && typeof input.total === "number" && input.total > 1) {
		alt = `${alt} (photo ${input.index + 1} of ${input.total})`;
	}
	return alt.length > ALT_MAX ? `${alt.slice(0, ALT_MAX - 1).trimEnd()}…` : alt;
}
