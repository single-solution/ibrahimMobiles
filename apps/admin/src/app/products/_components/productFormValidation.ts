/** Validators that convert a product form draft into a clean POST payload. */

import { capitalizeEachWord, filterAttributesForProduct, mergeProductPoolIntoAttributeOptions, type ProductAttributeConfig } from "@store/shared";
import type { GalleryImage } from "@/components/shared/uploads/imageStaging";

import { attributeValuesOnDraft, mergeVariantDraftAttributes } from "./productFormDrafts";
import type { CategorySurface, ProductDraft, ProductValidationError, ProductValidationFail, ProductValidationOk, ShellValidationOk, VariantDraft } from "./productFormTypes";

export function validateShellDraft(draft: Pick<ProductDraft, "categorySlug" | "brandSlug" | "name">): ShellValidationOk | ProductValidationFail {
	const errors: ProductValidationError[] = [];

	if (!draft.categorySlug) {
		errors.push({ path: "categorySlug", message: "Pick a category." });
	}
	if (!draft.brandSlug) {
		errors.push({ path: "brandSlug", message: "Pick a brand." });
	}
	const name = capitalizeEachWord(draft.name).trim();
	if (name.length < 2) {
		errors.push({ path: "name", message: "Product name is required." });
	} else if (name.length > 120) {
		errors.push({ path: "name", message: "Product name is too long (max 120)." });
	}

	if (errors.length > 0) {
		return { ok: false, errors };
	}

	return {
		ok: true,
		payload: {
			name,
			categorySlug: draft.categorySlug,
			brandSlug: draft.brandSlug,
		},
	};
}

function collectVariantErrors(
	variants: VariantDraft[],
	surface: CategorySurface,
	brandSlug: string,
	pathForIndex: (index: number) => string,
	productConfig: ProductAttributeConfig,
): ProductValidationError[] {
	const errors: ProductValidationError[] = [];
	const requiredAttributes = filterAttributesForProduct(surface.attributes, productConfig).map((attribute) => ({
		...attribute,
		options: mergeProductPoolIntoAttributeOptions(attribute, productConfig),
	}));

	variants.forEach((variant, index) => {
		const prefix = pathForIndex(index);
		if (!variant.gradeSlug) {
			errors.push({
				path: `${prefix}.gradeSlug`,
				message: "Pick a grade.",
			});
		}
		if (!Number.isInteger(variant.priceRupees) || variant.priceRupees <= 0) {
			errors.push({
				path: `${prefix}.priceRupees`,
				message: "Enter a price.",
			});
		}
		if (!Number.isInteger(variant.quantity) || variant.quantity < 0) {
			errors.push({
				path: `${prefix}.quantity`,
				message: "Quantity must be a non-negative whole number.",
			});
		}
		if (variant.warrantyDays !== null && (!Number.isInteger(variant.warrantyDays) || variant.warrantyDays < 0)) {
			errors.push({
				path: `${prefix}.warrantyDays`,
				message: "Warranty days must be a non-negative whole number.",
			});
		}
		if (variant.costRupees !== null && variant.costRupees !== undefined && (!Number.isFinite(variant.costRupees) || variant.costRupees < 0)) {
			errors.push({
				path: `${prefix}.costRupees`,
				message: "Cost must be a non-negative number (leave blank if unknown).",
			});
		}

		for (const attr of requiredAttributes) {
			const selectedValues = attributeValuesOnDraft(variant, attr.slug);
			if (selectedValues.length === 0) {
				errors.push({
					path: `${prefix}.attributes.${attr.slug}`,
					message: `Select a ${attr.label.toLowerCase()}.`,
				});
				continue;
			}

			for (const value of selectedValues) {
				const inPool = attr.options.some((option) => option.value.toLowerCase() === value.toLowerCase());
				if (!inPool) {
					errors.push({
						path: `${prefix}.attributes.${attr.slug}`,
						message: `${value} is not in this product's option pool for ${attr.label.toLowerCase()}.`,
					});
				}
			}
		}
	});

	return errors;
}

/** A product must have at least one photo in its shared gallery. */
export function collectProductImageErrors(images: GalleryImage[]): ProductValidationError[] {
	if (images.length > 0) {
		return [];
	}
	return [
		{
			path: "images",
			message: "Add at least one product photo.",
		},
	];
}

export function validateVariantDrafts(
	variants: VariantDraft[],
	surface: CategorySurface,
	brandSlug: string,
	productConfig: ProductAttributeConfig,
	pathForIndex: (index: number) => string = (index) => `variants.${index}`,
): ProductValidationOk | ProductValidationFail {
	const errors = collectVariantErrors(variants, surface, brandSlug, pathForIndex, productConfig);

	if (errors.length > 0) {
		return { ok: false, errors };
	}

	return {
		ok: true,
		payload: {
			name: "",
			categorySlug: surface.category.slug,
			brandSlug,
			variants: variants.map((variant) => {
				const out: ProductValidationOk["payload"]["variants"][number] = {
					gradeSlug: variant.gradeSlug,
					priceRupees: variant.priceRupees,
					quantity: variant.quantity,
					forceOutOfStock: variant.forceOutOfStock,
					attributes: mergeVariantDraftAttributes(variant),
				};
				if (variant.warrantyDays !== null) {
					out.warrantyDays = variant.warrantyDays;
				}
				if (variant.costRupees !== undefined) {
					out.costRupees = variant.costRupees;
				}
				if (variant.attributeDisplay && Object.keys(variant.attributeDisplay).length > 0) {
					out.attributeDisplay = { ...variant.attributeDisplay };
				}
				return out;
			}),
		},
	};
}

export function validateDraft(draft: ProductDraft, surface: CategorySurface | null, productConfig?: ProductAttributeConfig): ProductValidationOk | ProductValidationFail {
	const shell = validateShellDraft(draft);
	if (!shell.ok) {
		return shell;
	}

	if (!surface) {
		return { ok: false, errors: [{ path: "categorySlug", message: "Pick a category." }] };
	}

	if (draft.variants.length === 0) {
		return {
			ok: false,
			errors: [{ path: "variants", message: "Add at least one variant." }],
		};
	}

	const resolvedConfig = productConfig ?? ({ attributeSlugs: [], attributeOptionPool: {} } satisfies ProductAttributeConfig);

	const variantErrors = collectVariantErrors(draft.variants, surface, draft.brandSlug, (index) => `variants.${index}`, resolvedConfig);
	const imageErrors = collectProductImageErrors(draft.images);
	const allErrors = [...variantErrors, ...imageErrors];

	if (allErrors.length > 0) {
		return { ok: false, errors: allErrors };
	}

	const seoPayload = draft.seo ?? {};
	const hasSeo = Object.values(seoPayload).some((value) => value === true || (typeof value === "string" && value.length > 0));

	return {
		ok: true,
		payload: {
			...shell.payload,
			...(hasSeo ? { seo: seoPayload } : {}),
			variants: draft.variants.map((variant) => {
				const out: ProductValidationOk["payload"]["variants"][number] = {
					gradeSlug: variant.gradeSlug,
					priceRupees: variant.priceRupees,
					quantity: variant.quantity,
					forceOutOfStock: variant.forceOutOfStock,
					attributes: mergeVariantDraftAttributes(variant),
				};
				if (variant.warrantyDays !== null) {
					out.warrantyDays = variant.warrantyDays;
				}
				if (variant.costRupees !== undefined) {
					out.costRupees = variant.costRupees;
				}
				if (variant.attributeDisplay && Object.keys(variant.attributeDisplay).length > 0) {
					out.attributeDisplay = { ...variant.attributeDisplay };
				}
				return out;
			}),
		},
	};
}
