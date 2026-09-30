/**
 * Page-level JSON-LD helpers for the storefront. The schema builders
 * themselves are pure and unit-tested in `@store/shared`
 * (`seo/structuredData.ts`); pages assemble one `@graph` and render it via
 * `<PageJsonLd>` (`app/_components/seo/SiteJsonLd.tsx`).
 */

import type { AttributeDescriptor, FaqEntryInput, GradeDescriptor, Product } from "@store/shared";
import { buildProductFaqEntries, buildProductSeoFacts, maxWarrantyDaysForVariants } from "@store/shared";

/**
 * Q&A shown on the PDP (and mirrored in `FAQPage` markup): staff/AI FAQs
 * when stored, else formula FAQs built from the live variant matrix. Either
 * way they are rendered visibly — FAQ markup for hidden content violates
 * Google's structured-data policy.
 */
export function productFaqEntries(
	product: Product,
	storeName: string,
	options: {
		categoryLabel?: string;
		gradeLabels?: Record<string, string>;
		attributes?: AttributeDescriptor[];
		grades?: GradeDescriptor[];
	},
): FaqEntryInput[] {
	const stored = (product.seo?.faqs ?? []).filter((faq) => faq.question.trim() && faq.answer.trim());
	if (stored.length > 0) {
		return stored;
	}
	const facts = buildProductSeoFacts(product, storeName, options, options.categoryLabel ?? "");
	return buildProductFaqEntries(facts, {
		grades: options.grades?.map((grade) => ({ slug: grade.slug, label: grade.label, notes: grade.notes })) ?? [],
		maxWarrantyDays: maxWarrantyDaysForVariants(product.variants),
	});
}
