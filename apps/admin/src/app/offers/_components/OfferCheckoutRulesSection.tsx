import { STORE_CURRENCY_SYMBOL, type OfferCondition } from "@store/shared";
import { TextField } from "@/components/forms/TextField";
import { SelectField } from "@/components/forms/SelectField";
import { SelectionToggleCards } from "@/components/forms/SelectionToggleCards";
import { numericConditionValue, type CheckoutTrigger } from "./offerRulesHelpers";

interface OfferCheckoutRulesSectionProps {
	checkoutTrigger: CheckoutTrigger;
	onChangeCheckoutTrigger: (trigger: CheckoutTrigger) => void;
	cartTotalCondition: OfferCondition | undefined;
	paymentMethodCondition: OfferCondition | undefined;
	enabledPaymentMethodOptions: { value: string; label: string }[];
	onChangeCartTotal: (value: number) => void;
	onChangePaymentMethod: (value: string) => void;
}

export function OfferCheckoutRulesSection({
	checkoutTrigger,
	onChangeCheckoutTrigger,
	cartTotalCondition,
	paymentMethodCondition,
	enabledPaymentMethodOptions,
	onChangeCartTotal,
	onChangePaymentMethod,
}: OfferCheckoutRulesSectionProps) {
	return (
		<section className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] md:p-5">
			<h3 className="text-[14px] font-bold tracking-tight text-[var(--color-ink-900)]">Checkout rules</h3>
			<SelectionToggleCards
				label="Checkout trigger"
				value={checkoutTrigger}
				onChange={onChangeCheckoutTrigger}
				columns={2}
				options={[
					{
						value: "cart_total",
						title: "Cart total",
						description: "Triggered by minimum spend.",
					},
					{
						value: "payment_method",
						title: "Payment method",
						description: "Specific checkout payment type.",
					},
				]}
			/>

			{checkoutTrigger === "cart_total" ? (
				<div className="rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-canvas)] p-4">
					<TextField
						label={`Minimum cart total (${STORE_CURRENCY_SYMBOL})`}
						type="number"
						min="0"
						value={numericConditionValue(cartTotalCondition?.value)}
						onChange={(event) => {
							const parsed = parseFloat(event.target.value);
							onChangeCartTotal(Number.isNaN(parsed) ? 0 : parsed);
						}}
						placeholder="e.g. 5000"
					/>
				</div>
			) : (
				<div className="rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-canvas)] p-4">
					{enabledPaymentMethodOptions.length > 0 ? (
						<SelectField
							label="Required payment method"
							value={typeof paymentMethodCondition?.value === "string" ? paymentMethodCondition.value : ""}
							onChange={(event) => onChangePaymentMethod(event.target.value)}
							options={enabledPaymentMethodOptions.map((option) => ({ value: option.value, label: option.label }))}
						/>
					) : (
						<p className="text-[13px] text-[var(--color-ink-500)]">No payment methods are enabled in Settings → Payments. Enable at least one method to use this trigger.</p>
					)}
				</div>
			)}
		</section>
	);
}
