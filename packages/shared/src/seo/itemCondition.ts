/**
 * Grade → item condition, shared by Product JSON-LD and the Merchant feed so
 * the two can never disagree (Merchant Center flags mismatches between the
 * feed and on-page structured data).
 *
 * Grades are admin-defined, so this is a keyword heuristic on slug + label:
 *   - "refurb…"                                  → refurbished
 *   - "like new" / "as new" / "open box"         → used (Google: refurbished
 *     means professionally restored; a clean used phone is still `used`)
 *   - "new" / "brand new" / "sealed" / "box pack" / "non active" → new
 *   - anything else                              → used
 */

export type ItemCondition = "new" | "refurbished" | "used";

export const SCHEMA_ITEM_CONDITION: Record<ItemCondition, string> = {
	new: "https://schema.org/NewCondition",
	refurbished: "https://schema.org/RefurbishedCondition",
	used: "https://schema.org/UsedCondition",
};

export function resolveGradeCondition(gradeSlug: string, gradeLabel?: string): ItemCondition {
	const haystack = ` ${`${gradeSlug} ${gradeLabel ?? ""}`.toLowerCase().replace(/[-_]+/g, " ")} `;
	if (haystack.includes("refurb")) {
		return "refurbished";
	}
	if (/\b(like|as)\s*new\b|\bopen\s*box\b|\bused\b|\bpre\s*owned\b/.test(haystack)) {
		return "used";
	}
	if (/\b(brand\s*new|new|sealed|box\s*pack(ed)?|non\s*active)\b/.test(haystack)) {
		return "new";
	}
	return "used";
}

export function schemaItemConditionForGrade(gradeSlug: string, gradeLabel?: string): string {
	return SCHEMA_ITEM_CONDITION[resolveGradeCondition(gradeSlug, gradeLabel)];
}

/** Human prefix for copy ("Used", "Refurbished", "New"). */
export function conditionAdjective(condition: ItemCondition): string {
	return condition === "new" ? "New" : condition === "refurbished" ? "Refurbished" : "Used";
}
