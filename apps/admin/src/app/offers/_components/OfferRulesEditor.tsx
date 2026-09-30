import { useState, useMemo, useEffect } from "react";
import { Plus } from "lucide-react";
import type { OfferCondition, OfferAction, OfferSchedule, OfferConstraints } from "@store/shared";
import { formatOfferScopeConflictMessage, normalizeCatalogOfferAction, normalizeOfferConstraintsForScope, wouldProductSelectionConflict } from "@store/shared";
import type { AdminCategory, AdminBrand, AdminGrade, AdminAttribute, AdminProductSummary, AdminOffer } from "@/types/models";
import { SelectionToggleCards } from "@/components/forms/SelectionToggleCards";
import { Switch } from "@/components/forms/Switch";
import { Button, useStoreSettings } from "@store/ui";
import { apiFetch } from "@/lib/api";
import { OfferCatalogScenarioCard } from "./OfferCatalogScenarioCard";
import { OfferCheckoutRulesSection } from "./OfferCheckoutRulesSection";
import { OfferDiscountActionSection } from "./OfferDiscountActionSection";
import { OfferScheduleSection } from "./OfferScheduleSection";
import {
	CATALOG_ACTION_TYPES,
	CHECKOUT_ACTION_TYPES,
	PAYMENT_METHOD_OPTIONS,
	addCatalogScenario,
	defaultCatalogConditions,
	listCatalogScenarios,
	removeCatalogScenario,
	updateCatalogScenario,
	type CheckoutTrigger,
	type OfferScope,
} from "./offerRulesHelpers";

interface OfferRulesEditorProps {
	conditions: OfferCondition[];
	onChangeConditions: (conditions: OfferCondition[]) => void;
	action: OfferAction;
	onChangeAction: (action: OfferAction) => void;
	schedule: OfferSchedule;
	onChangeSchedule: (schedule: OfferSchedule) => void;
	constraints: OfferConstraints;
	onChangeConstraints: (constraints: OfferConstraints) => void;
	peerOffers?: AdminOffer[];
	editingOfferId?: string | null;
	onScopeConflict?: (message: string) => void;
}

export function OfferRulesEditor({
	conditions,
	onChangeConditions,
	action,
	onChangeAction,
	schedule,
	onChangeSchedule,
	constraints,
	onChangeConstraints,
	peerOffers = [],
	editingOfferId = null,
	onScopeConflict,
}: OfferRulesEditorProps) {
	const storeSettings = useStoreSettings();
	const [categories, setCategories] = useState<AdminCategory[]>([]);
	const [brands, setBrands] = useState<AdminBrand[]>([]);
	const [grades, setGrades] = useState<AdminGrade[]>([]);
	const [products, setProducts] = useState<AdminProductSummary[]>([]);
	const [attributes, setAttributes] = useState<AdminAttribute[]>([]);

	const [pickerLoadError, setPickerLoadError] = useState(false);
	const [pickerReloadToken, setPickerReloadToken] = useState(0);

	// Picker options for the scenario builders. A failed list would leave its
	// picker silently empty, so any rejection surfaces a retry notice.
	useEffect(() => {
		let cancelled = false;
		const requests: Array<Promise<unknown>> = [
			apiFetch<{ items: AdminCategory[] }>("/api/categories?limit=100").then((res) => !cancelled && setCategories(res.items)),
			apiFetch<{ items: AdminBrand[] }>("/api/brands?limit=200").then((res) => !cancelled && setBrands(res.items)),
			apiFetch<{ items: AdminGrade[] }>("/api/grades?limit=100").then((res) => !cancelled && setGrades(res.items)),
			apiFetch<{ items: AdminAttribute[] }>("/api/attributes?limit=100").then((res) => !cancelled && setAttributes(res.items)),
			apiFetch<{ items: AdminProductSummary[] }>("/api/products?limit=200").then((res) => !cancelled && setProducts(res.items)),
		];
		void Promise.allSettled(requests).then((results) => {
			if (!cancelled && results.some((result) => result.status === "rejected")) {
				setPickerLoadError(true);
			}
		});
		return () => {
			cancelled = true;
		};
	}, [pickerReloadToken]);

	function retryPickerLoad() {
		setPickerLoadError(false);
		setPickerReloadToken((token) => token + 1);
	}

	// Split conditions into logical groups
	const cartTotalCondition = useMemo(() => conditions.find((c) => c.type === "cart_total"), [conditions]);
	const paymentMethodCondition = useMemo(() => conditions.find((c) => c.type === "payment_method"), [conditions]);
	const minQuantityCondition = useMemo(() => conditions.find((c) => c.type === "min_quantity"), [conditions]);

	const scenarios = useMemo(() => listCatalogScenarios(conditions), [conditions]);

	const catalogScenarios = useMemo(() => {
		if (scenarios.length > 0) {
			return scenarios;
		}
		return [{ type: "group" as const, operator: "and" as const, value: [] }];
	}, [scenarios]);

	const peerOfferRows = useMemo(
		() =>
			peerOffers.map((offer) => ({
				id: offer.id,
				title: offer.title,
				conditions: offer.conditions ?? [],
			})),
		[peerOffers],
	);

	function trySelectProduct(scenarioIndex: number, product: AdminProductSummary, nextValue: string) {
		if (!nextValue) {
			updateScenario(scenarioIndex, "products", []);
			return;
		}

		const catalogProduct = {
			id: product.id,
			name: product.name,
			categorySlug: product.categorySlug,
			brandSlug: product.brand.slug,
			variants: [{ gradeSlug: product.gradeSlugs[0] ?? "", attributes: {} }],
		};
		const conflict = wouldProductSelectionConflict(conditions, scenarioIndex, catalogProduct, peerOfferRows, editingOfferId ?? undefined);
		if (conflict) {
			const message = formatOfferScopeConflictMessage(conflict);
			onScopeConflict?.(message);
			return;
		}

		updateScenario(scenarioIndex, "products", [nextValue]);
	}

	function isProductOptionBlocked(scenarioIndex: number, product: AdminProductSummary): boolean {
		const catalogProduct = {
			id: product.id,
			name: product.name,
			categorySlug: product.categorySlug,
			brandSlug: product.brand.slug,
			variants: product.gradeSlugs.map((gradeSlug) => ({ gradeSlug, attributes: {} })),
		};
		return wouldProductSelectionConflict(conditions, scenarioIndex, catalogProduct, peerOfferRows, editingOfferId ?? undefined) !== null;
	}

	const scope: OfferScope = useMemo(() => {
		if (cartTotalCondition || paymentMethodCondition) {
			return "checkout";
		}
		return "catalog";
	}, [cartTotalCondition, paymentMethodCondition]);

	const checkoutTrigger: CheckoutTrigger = useMemo(() => {
		if (paymentMethodCondition && !cartTotalCondition) {
			return "payment_method";
		}
		return "cart_total";
	}, [cartTotalCondition, paymentMethodCondition]);

	const enabledPaymentMethodOptions = useMemo(() => PAYMENT_METHOD_OPTIONS.filter((option) => storeSettings[option.settingsKey]), [storeSettings]);

	const actionTypeOptions = scope === "catalog" ? CATALOG_ACTION_TYPES : CHECKOUT_ACTION_TYPES;

	useEffect(() => {
		if (scope !== "catalog") {
			return;
		}
		if (action.type === "free_shipping" || action.type === "buy_x_get_y" || action.target !== "matched_items") {
			onChangeAction(normalizeCatalogOfferAction(action));
		}
	}, [action, onChangeAction, scope]);

	useEffect(() => {
		if (scope !== "catalog") {
			return;
		}
		if (constraints.allowLoyaltyPoints) {
			onChangeConstraints(normalizeOfferConstraintsForScope(conditions, constraints));
		}
	}, [conditions, constraints, onChangeConstraints, scope]);

	function preserveMinQuantityCondition(nextConditions: OfferCondition[]): OfferCondition[] {
		const minQuantity = conditions.find((condition) => condition.type === "min_quantity");
		if (!minQuantity || nextConditions.some((condition) => condition.type === "min_quantity")) {
			return nextConditions;
		}
		return [...nextConditions, minQuantity];
	}

	function setScope(newScope: OfferScope) {
		if (newScope === "catalog") {
			onChangeConditions(preserveMinQuantityCondition(defaultCatalogConditions()));
			onChangeAction(normalizeCatalogOfferAction({ ...action, target: "matched_items" }));
			onChangeConstraints(normalizeOfferConstraintsForScope(defaultCatalogConditions(), constraints));
			return;
		}

		onChangeConditions(
			preserveMinQuantityCondition([
				{
					type: "cart_total",
					operator: "gte",
					value: typeof cartTotalCondition?.value === "number" && !Number.isNaN(cartTotalCondition.value) ? cartTotalCondition.value : 0,
				},
			]),
		);
		onChangeAction({ ...action, target: "cart_total" });
	}

	function setCheckoutTrigger(trigger: CheckoutTrigger) {
		if (trigger === "cart_total") {
			onChangeConditions(
				preserveMinQuantityCondition([
					{
						type: "cart_total",
						operator: "gte",
						value: typeof cartTotalCondition?.value === "number" && !Number.isNaN(cartTotalCondition.value) ? cartTotalCondition.value : 0,
					},
				]),
			);
			return;
		}

		const currentPaymentValue = typeof paymentMethodCondition?.value === "string" ? paymentMethodCondition.value : "";
		const defaultPaymentValue = enabledPaymentMethodOptions.some((option) => option.value === currentPaymentValue)
			? currentPaymentValue
			: (enabledPaymentMethodOptions[0]?.value ?? "");

		onChangeConditions(preserveMinQuantityCondition([{ type: "payment_method", operator: "in", value: defaultPaymentValue }]));
	}

	function updateCartTotalCondition(value: number) {
		onChangeConditions(preserveMinQuantityCondition([{ type: "cart_total", operator: "gte", value }]));
	}

	function updatePaymentMethodCondition(value: string) {
		if (!value) {
			return;
		}
		onChangeConditions(preserveMinQuantityCondition([{ type: "payment_method", operator: "in", value }]));
	}

	function addScenario() {
		onChangeConditions(addCatalogScenario(conditions));
	}

	function removeScenario(index: number) {
		const nextConditions = removeCatalogScenario(conditions, index);
		if (nextConditions) {
			onChangeConditions(nextConditions);
		}
	}

	function updateScenario(index: number, type: OfferCondition["type"], values: unknown, operator: OfferCondition["operator"] = "in") {
		onChangeConditions(updateCatalogScenario(conditions, index, type, values, operator));
	}

	return (
		<div className="space-y-8">
			{pickerLoadError ? (
				<div role="alert" className="flex flex-wrap items-center gap-2">
					<p className="text-[13px] text-[var(--color-danger-700)]">
						Some categories, brands, grades, attributes or products could not be loaded, so their pickers may be incomplete.
					</p>
					<Button type="button" variant="secondary" size="sm" onClick={retryPickerLoad}>
						Retry
					</Button>
				</div>
			) : null}
			{/* 1. SCOPE */}
			<section className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] md:p-5">
				<h3 className="text-[14px] font-bold tracking-tight text-[var(--color-ink-900)]">1. What triggers this offer?</h3>
				<SelectionToggleCards
					value={scope}
					onChange={setScope}
					columns={2}
					options={[
						{
							value: "catalog",
							title: "Catalog",
							description: "Category or product scope — one catalog deal per product. Checkout offers are separate.",
						},
						{
							value: "checkout",
							title: "Checkout",
							description: "Minimum spend and/or payment method.",
						},
					]}
				/>
			</section>

			{scope === "catalog" && (
				<section className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] md:p-5">
					<div className="flex items-center justify-between">
						<div>
							<h3 className="text-[14px] font-bold tracking-tight text-[var(--color-ink-900)]">Catalog rules</h3>
							<p className="mt-1 text-[13px] text-[var(--color-ink-500)]">
								Pick a category (required), then optionally narrow by grade, brand, product, or variant. Add scenarios for OR paths. Overlapping products are blocked.
							</p>
						</div>
						<Button type="button" variant="outline" size="sm" onClick={addScenario} className="h-7 px-2.5 text-[12px]">
							<Plus size={12} className="mr-1" />
							Add scenario
						</Button>
					</div>

					<div className="space-y-4">
						{catalogScenarios.map((scenario: OfferCondition, scenarioIndex: number) => (
							<OfferCatalogScenarioCard
								key={scenarioIndex}
								scenario={scenario}
								scenarioIndex={scenarioIndex}
								canRemoveScenario={scenarios.length > 1}
								categories={categories}
								brands={brands}
								grades={grades}
								products={products}
								attributes={attributes}
								onRemoveScenario={removeScenario}
								updateScenario={updateScenario}
								isProductOptionBlocked={isProductOptionBlocked}
								trySelectProduct={trySelectProduct}
							/>
						))}
					</div>
				</section>
			)}

			{scope === "checkout" && (
				<OfferCheckoutRulesSection
					checkoutTrigger={checkoutTrigger}
					onChangeCheckoutTrigger={setCheckoutTrigger}
					cartTotalCondition={cartTotalCondition}
					paymentMethodCondition={paymentMethodCondition}
					enabledPaymentMethodOptions={enabledPaymentMethodOptions}
					onChangeCartTotal={updateCartTotalCondition}
					onChangePaymentMethod={updatePaymentMethodCondition}
				/>
			)}

			{/* 2. DISCOUNT ACTION */}
			<OfferDiscountActionSection
				action={action}
				onChangeAction={onChangeAction}
				actionTypeOptions={actionTypeOptions}
				conditions={conditions}
				onChangeConditions={onChangeConditions}
				minQuantityCondition={minQuantityCondition}
			/>

			{/* 3. SCHEDULE */}
			<OfferScheduleSection schedule={schedule} onChangeSchedule={onChangeSchedule} />

			{scope === "checkout" ? (
				<section className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] md:p-5">
					<h3 className="text-[14px] font-bold tracking-tight text-[var(--color-ink-900)]">4. Checkout constraints</h3>
					<Switch
						label="Allow loyalty points"
						description="When off, customers cannot redeem loyalty points while this checkout offer applies."
						checked={constraints.allowLoyaltyPoints}
						onCheckedChange={(checked) => onChangeConstraints({ ...constraints, allowLoyaltyPoints: checked })}
					/>
				</section>
			) : null}
		</div>
	);
}
