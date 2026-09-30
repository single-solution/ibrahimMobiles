/**
 * In-memory shape for the `/products/new` form. Mirrors the AdminVariant
 * payload but every field is optional during authoring; `validate()` is
 * the canonical conversion to a clean POST body.
 *
 * Entry point: re-exports the form types, draft helpers, variant ordering,
 * validators, and error helpers from their dedicated modules.
 */

export type {
	CategorySurface,
	DescribeVariantDraftLabelOptions,
	ProductDraft,
	ProductValidationError,
	ProductValidationFail,
	ProductValidationOk,
	ShellValidationOk,
	VariantAttributesMap,
	VariantAttributeValue,
	VariantDraft,
} from "./productFormTypes";
export {
	adminVariantToDraft,
	attributeOptionValueMatches,
	attributeValuesInclude,
	attributeValuesOnDraft,
	attributeValuesWithout,
	canonicalizeSelectedOptionKeys,
	emptyDraft,
	emptyVariantDraft,
	mergeVariantDraftAttributes,
	newVariantUid,
	resolveCanonicalAttributeOptionValue,
} from "./productFormDrafts";
export { compareVariantDraftsForDisplay, describeVariantDraftLabel, sortVariantDraftsForDisplay } from "./productFormVariantOrder";
export { collectProductImageErrors, validateDraft, validateShellDraft, validateVariantDrafts } from "./productFormValidation";
export { errorsByPath, gradeErrorCount, gradeHasErrors, variantErrorCount, variantHasErrors } from "./productFormErrors";
