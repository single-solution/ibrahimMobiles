import { Grade } from "@store/db";
import { logger } from "@store/shared";

import { gradeLabelKey } from "@/lib/orders/itemSnapshot";
import type { ResolvedItem } from "@/lib/orders/pricing";

/** Grade labels for the lines being placed (`categorySlug:gradeSlug` → label). Best-effort: a failed lookup falls back to humanised slugs. */
export async function loadGradeLabelsForItems(items: readonly ResolvedItem[]): Promise<Map<string, string>> {
	const pairs = items.filter((line) => line.variant.gradeSlug).map((line) => ({ categorySlug: line.productDoc.categorySlug, slug: line.variant.gradeSlug }));
	if (pairs.length === 0) {
		return new Map();
	}
	try {
		const grades = await Grade.find({ $or: pairs }).select("categorySlug slug label").lean<Array<{ categorySlug: string; slug: string; label: string }>>();
		return new Map(grades.map((grade) => [gradeLabelKey(grade.categorySlug, grade.slug), grade.label]));
	} catch (error) {
		logger.warn({ error }, "Grade label lookup for order snapshot failed");
		return new Map();
	}
}
