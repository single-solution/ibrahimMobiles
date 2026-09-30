import { STORE_CURRENCY_SYMBOL, type OfferCondition, type OfferAction } from "@store/shared";
import { TextField } from "@/components/forms/TextField";
import { SelectField } from "@/components/forms/SelectField";
import { numericConditionValue } from "./offerRulesHelpers";

interface OfferDiscountActionSectionProps {
	action: OfferAction;
	onChangeAction: (action: OfferAction) => void;
	actionTypeOptions: { value: string; label: string }[];
	conditions: OfferCondition[];
	onChangeConditions: (conditions: OfferCondition[]) => void;
	minQuantityCondition: OfferCondition | undefined;
}

export function OfferDiscountActionSection({ action, onChangeAction, actionTypeOptions, conditions, onChangeConditions, minQuantityCondition }: OfferDiscountActionSectionProps) {
	return (
		<section className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] md:p-5">
			<h3 className="text-[14px] font-bold tracking-tight text-[var(--color-ink-900)]">2. Discount Action</h3>
			<div className="flex w-full flex-wrap items-end gap-3">
				<div className="min-w-0 flex-1 basis-48">
					<SelectField
						label="Type"
						value={action.type}
						onChange={(event) => onChangeAction({ ...action, type: event.target.value as OfferAction["type"] })}
						options={actionTypeOptions}
					/>
				</div>
				{action.type !== "free_shipping" && (
					<div className="w-28 shrink-0">
						<TextField
							label="Value"
							type="number"
							min={action.type === "percentage_discount" ? "0.01" : "0"}
							max={action.type === "percentage_discount" ? "100" : undefined}
							step="0.01"
							value={action.value}
							onChange={(e) => onChangeAction({ ...action, value: parseFloat(e.target.value) || 0 })}
							trailingAddon={action.type === "percentage_discount" ? "%" : STORE_CURRENCY_SYMBOL}
						/>
					</div>
				)}
				<div className="min-w-0 flex-1 basis-40">
					<TextField
						label="Min. Qty (Optional)"
						type="number"
						min="1"
						value={numericConditionValue(minQuantityCondition?.value)}
						onChange={(e) => {
							const val = parseInt(e.target.value, 10);
							const next = [...conditions];
							const idx = next.findIndex((c) => c.type === "min_quantity");
							if (isNaN(val) || val <= 0) {
								if (idx > -1) next.splice(idx, 1);
							} else {
								if (idx > -1) {
									next[idx] = { type: "min_quantity", operator: "gte", value: val };
								} else {
									next.push({ type: "min_quantity", operator: "gte", value: val });
								}
							}
							onChangeConditions(next);
						}}
						placeholder="e.g. 2"
					/>
				</div>
			</div>
		</section>
	);
}
