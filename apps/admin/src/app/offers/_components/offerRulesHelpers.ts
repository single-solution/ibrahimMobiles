import { STORE_CURRENCY_SYMBOL, type OfferCondition } from "@store/shared";

export type OfferScope = "catalog" | "checkout";
export type CheckoutTrigger = "cart_total" | "payment_method";

/**
 * `<input type="datetime-local">` value in the browser's local time.
 * The input is parsed back with `new Date(value)` (local), so rendering via
 * `toISOString()` (UTC) shifted the offer window by the UTC offset on every edit.
 */
export function toDateTimeLocalValue(value: Date | string | undefined): string {
	if (!value) return "";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	const pad = (part: number) => String(part).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const PAYMENT_METHOD_OPTIONS = [
	{ value: "bank-transfer", label: "Bank transfer", settingsKey: "paymentBankTransferEnabled" as const },
	{ value: "cod", label: "Cash on delivery", settingsKey: "paymentCodEnabled" as const },
];

export const CATALOG_ACTION_TYPES = [
	{ value: "percentage_discount", label: "Percentage Discount (%)" },
	{ value: "fixed_amount_discount", label: `Fixed Amount Discount (${STORE_CURRENCY_SYMBOL})` },
];

export const CHECKOUT_ACTION_TYPES = [...CATALOG_ACTION_TYPES, { value: "free_shipping", label: "Free Shipping" }];

export function defaultCatalogConditions(): OfferCondition[] {
	return [
		{
			type: "group",
			operator: "or",
			value: [{ type: "group", operator: "and", value: [] }],
		},
	];
}

function findCatalogOrGroup(conditions: OfferCondition[]): OfferCondition | undefined {
	return conditions.find((condition) => condition.type === "group" && condition.operator === "or");
}

export function listCatalogScenarios(conditions: OfferCondition[]): OfferCondition[] {
	const orGroup = findCatalogOrGroup(conditions);
	if (!orGroup || !Array.isArray(orGroup.value)) {
		return [];
	}
	return (orGroup.value as OfferCondition[]).filter((condition) => condition.type === "group" && condition.operator === "and");
}

export function numericConditionValue(value: unknown): number | "" {
	return typeof value === "number" && !Number.isNaN(value) ? value : "";
}

export function addCatalogScenario(conditions: OfferCondition[]): OfferCondition[] {
	const nextConditions = [...conditions];
	const orGroupIdx = nextConditions.findIndex((condition) => condition.type === "group" && condition.operator === "or");

	if (orGroupIdx === -1) {
		nextConditions.push({
			type: "group",
			operator: "or",
			value: [
				{ type: "group", operator: "and", value: [] },
				{ type: "group", operator: "and", value: [] },
			],
		});
	} else {
		const orGroup = { ...nextConditions[orGroupIdx] };
		orGroup.value = [...(Array.isArray(orGroup.value) ? orGroup.value : []), { type: "group", operator: "and", value: [] }];
		nextConditions[orGroupIdx] = orGroup;
	}

	return nextConditions;
}

/** Returns `null` when nothing should change (no OR group, or it would leave zero scenarios). */
export function removeCatalogScenario(conditions: OfferCondition[], index: number): OfferCondition[] | null {
	const nextConditions = [...conditions];
	const orGroupIdx = nextConditions.findIndex((condition) => condition.type === "group" && condition.operator === "or");
	if (orGroupIdx === -1) {
		return null;
	}

	const orGroup = { ...nextConditions[orGroupIdx] };
	const newScenarios = Array.isArray(orGroup.value) ? [...orGroup.value] : [];
	newScenarios.splice(index, 1);

	if (newScenarios.length === 0) {
		return null;
	}

	orGroup.value = newScenarios;
	nextConditions[orGroupIdx] = orGroup;
	return nextConditions;
}

export function updateCatalogScenario(
	conditions: OfferCondition[],
	index: number,
	type: OfferCondition["type"],
	values: unknown,
	operator: OfferCondition["operator"] = "in",
): OfferCondition[] {
	const nextConditions = [...conditions];
	let orGroupIdx = nextConditions.findIndex((c) => c.type === "group" && c.operator === "or");

	if (orGroupIdx === -1) {
		nextConditions.push({ type: "group", operator: "or", value: [] });
		orGroupIdx = nextConditions.length - 1;
	}

	const orGroup = { ...nextConditions[orGroupIdx] };
	const newScenarios = Array.isArray(orGroup.value) ? [...orGroup.value] : [];

	if (!newScenarios[index]) {
		newScenarios[index] = { type: "group", operator: "and", value: [] };
	}

	const scenario = { ...newScenarios[index] };
	const subConditions = Array.isArray(scenario.value) ? [...scenario.value] : [];

	const subIdx = subConditions.findIndex((c: OfferCondition) => c.type === type);

	let isEmpty = false;
	if (Array.isArray(values)) {
		isEmpty = values.length === 0;
	} else if (type === "min_quantity") {
		isEmpty = isNaN(values as number);
	} else if (typeof values === "object" && values !== null && "slug" in values) {
		isEmpty = !(values as { slug?: string }).slug;
	} else {
		isEmpty = !values;
	}

	if (isEmpty) {
		if (subIdx > -1) subConditions.splice(subIdx, 1);
	} else {
		if (subIdx > -1) {
			subConditions[subIdx] = { type, operator, value: values };
		} else {
			subConditions.push({ type, operator, value: values });
		}
	}

	const downstreamByType: Partial<Record<OfferCondition["type"], OfferCondition["type"][]>> = {
		categories: ["grades", "brands", "products", "attributes"],
		grades: ["products", "attributes"],
		brands: ["products", "attributes"],
		products: ["attributes"],
	};
	const downstreamTypes = downstreamByType[type];
	if (downstreamTypes?.length) {
		for (let conditionIndex = subConditions.length - 1; conditionIndex >= 0; conditionIndex -= 1) {
			if (downstreamTypes.includes(subConditions[conditionIndex]?.type)) {
				subConditions.splice(conditionIndex, 1);
			}
		}
	}

	scenario.value = subConditions;
	newScenarios[index] = scenario;
	orGroup.value = newScenarios;
	nextConditions[orGroupIdx] = orGroup;

	return nextConditions;
}
