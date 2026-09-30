"use client";

/** Checkout aside — loyalty redemption and order summary panels. */

import { ArrowUpRight, Sparkles } from "lucide-react";
import { CheckoutPolicyNotice } from "@/app/checkout/_components/CheckoutPolicyNotice";
import {
	LOYALTY_MAX_REDEEM_PERCENT,
	LOYALTY_MIN_REDEEM,
	LOYALTY_PROGRAM_NAME,
	classNames,
	formatPoints,
	formatPrice,
	getPaymentMethods,
	pointsToRupees,
	STORE_LOCALE,
} from "@store/shared";
import { Button, useStoreSettings } from "@store/ui";
import { Card } from "@/components/ui/Card";
import { PanelHeader, SummaryRow } from "@/app/checkout/_components/CheckoutPrimitives";
import type { DeliveryMethod, PaymentMethodId } from "@/app/checkout/_components/CheckoutPanels";

export function OrderSummaryPreview({
	totals,
	delivery,
	payment,
}: {
	totals: {
		itemCount: number;
		subtotalRupees: number;
		offersDiscountRupees?: number;
		paymentSurchargeRupees?: number;
		deliveryRupees: number;
		pointsRedeemedRupees: number;
		totalRupees: number;
	};
	delivery: DeliveryMethod;
	payment: PaymentMethodId;
}) {
	return (
		<OrderSummaryPanel
			totals={totals}
			payment={payment}
			delivery={delivery}
			isPlacing={false}
			isValid={false}
			pointsEarnedOnThisOrder={0}
			pointsRedeemed={0}
			errorMessage={null}
			infoMessage="Sign in to place this order."
		/>
	);
}

export interface LoyaltyPanelProps {
	balance: number;
	maxPointsForOrder: number;
	shouldRedeemLoyalty: boolean;
	onToggle: (next: boolean) => void;
	isAllowedWithOffers?: boolean;
}

export function LoyaltyPanel({ balance, maxPointsForOrder, shouldRedeemLoyalty, onToggle, isAllowedWithOffers = true }: LoyaltyPanelProps) {
	const cantRedeem = maxPointsForOrder < LOYALTY_MIN_REDEEM;
	const valueInRupees = pointsToRupees(maxPointsForOrder);
	const isOn = shouldRedeemLoyalty && !cantRedeem;

	return (
		<Card className="overflow-hidden">
			<div className="flex items-center justify-between gap-3 border-b border-[var(--color-ink-100)] bg-[var(--color-accent-50)] px-4 py-3 md:px-5">
				<PanelHeader icon={<Sparkles size={14} />} eyebrow={`04 · ${LOYALTY_PROGRAM_NAME}`} title="Use your points" />
				<div className="text-right">
					<p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--color-accent-700)]">Available</p>
					<p className="font-mono text-[15px] font-semibold tracking-tight text-[var(--color-accent-800)]">{formatPoints(balance)}</p>
				</div>
			</div>

			<div className="p-4 md:p-5">
				{!isAllowedWithOffers ? (
					<p className="text-[12.5px] text-[var(--color-ink-500)]">
						An active offer is already applied to this order, so {LOYALTY_PROGRAM_NAME} can&rsquo;t be redeemed on top. Your balance stays untouched for a future order.
					</p>
				) : cantRedeem ? (
					<p className="text-[12.5px] text-[var(--color-ink-500)]">
						Need at least {LOYALTY_MIN_REDEEM} points to redeem on this order. Keep shopping and your points will pile up — capped at {LOYALTY_MAX_REDEEM_PERCENT}% of any order.
					</p>
				) : (
					<button
						type="button"
						role="switch"
						aria-checked={isOn}
						onClick={() => onToggle(!isOn)}
						className={classNames(
							"tap flex w-full items-center justify-between gap-3 rounded-[var(--radius-md)] border p-3 text-left transition-colors md:p-3.5",
							isOn ? "border-[var(--color-accent-500)] bg-[var(--color-accent-50)]" : "border-[var(--color-ink-100)] bg-[var(--color-canvas)] hover:border-[var(--color-ink-200)]",
						)}
					>
						<span className="min-w-0">
							<span className={classNames("block text-[13.5px] font-semibold tracking-tight", isOn ? "text-[var(--color-accent-800)]" : "text-[var(--color-ink-900)]")}>
								{isOn ? `Applying ${formatPoints(maxPointsForOrder)}` : `Apply ${formatPoints(maxPointsForOrder)}`}
							</span>
							<span className="mt-0.5 block text-[12px] text-[var(--color-ink-600)]">
								{isOn
									? `Saving ${formatPrice(valueInRupees)} on this order — max allowed (${LOYALTY_MAX_REDEEM_PERCENT}% cap).`
									: `Save ${formatPrice(valueInRupees)} — we'll auto-apply the max we can on this order.`}
							</span>
						</span>
						<span
							aria-hidden
							className={classNames(
								"relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors",
								isOn ? "bg-[var(--color-accent-500)]" : "bg-[var(--color-ink-200)]",
							)}
						>
							<span
								className={classNames(
									"inline-block size-5 transform rounded-full bg-[var(--color-surface)] shadow-[var(--shadow-sm)] transition-transform",
									isOn ? "translate-x-[18px]" : "translate-x-[2px]",
								)}
							/>
						</span>
					</button>
				)}
			</div>
		</Card>
	);
}

export interface OrderSummaryPanelProps {
	totals: {
		itemCount: number;
		subtotalRupees: number;
		offersDiscountRupees?: number;
		paymentSurchargeRupees?: number;
		deliveryRupees: number;
		pointsRedeemedRupees: number;
		totalRupees: number;
	};
	payment: PaymentMethodId;
	delivery: DeliveryMethod;
	isPlacing: boolean;
	isValid: boolean;
	pointsEarnedOnThisOrder: number;
	pointsRedeemed: number;
	errorMessage: string | null;
	infoMessage?: string | null;
}

export function OrderSummaryPanel({ totals, payment, delivery, isPlacing, isValid, pointsEarnedOnThisOrder, pointsRedeemed, errorMessage, infoMessage }: OrderSummaryPanelProps) {
	const settings = useStoreSettings();
	const paymentMethods = getPaymentMethods(settings);
	return (
		<Card className="overflow-hidden">
			<div className="border-b border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/60 p-4 md:p-5">
				<p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Order summary</p>
				<p className="mt-1 text-[13px] text-[var(--color-ink-700)]">
					{totals.itemCount} {totals.itemCount === 1 ? "item" : "items"} · paying with{" "}
					<span className="font-semibold text-[var(--color-ink-900)]">{paymentMethods.find((method) => method.id === payment)?.label}</span>
				</p>
			</div>

			<div className="space-y-2.5 p-4 md:p-5">
				<SummaryRow label="Subtotal" value={formatPrice(totals.subtotalRupees)} />
				{(totals.offersDiscountRupees ?? 0) > 0 && <SummaryRow label="Offers discount" value={`− ${formatPrice(totals.offersDiscountRupees!)}`} tone="success" />}
				{(totals.paymentSurchargeRupees ?? 0) > 0 && <SummaryRow label="Cash handling" value={`+ ${formatPrice(totals.paymentSurchargeRupees!)}`} />}
				<SummaryRow
					label={delivery === "pickup" ? "Pickup" : "Delivery"}
					value={totals.deliveryRupees > 0 ? formatPrice(totals.deliveryRupees) : "Free"}
					tone={totals.deliveryRupees > 0 ? "default" : "success"}
				/>
				{totals.pointsRedeemedRupees > 0 && (
					<SummaryRow
						label={`${LOYALTY_PROGRAM_NAME} (${pointsRedeemed.toLocaleString(STORE_LOCALE)} pts)`}
						value={`− ${formatPrice(totals.pointsRedeemedRupees)}`}
						tone="success"
					/>
				)}
				<hr className="border-[var(--color-ink-100)]" />
				<div className="flex items-baseline justify-between">
					<p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-700)]">Total</p>
					<p data-testid="checkout-total" className="text-[20px] font-semibold tracking-tight text-[var(--color-ink-900)]">
						{formatPrice(totals.totalRupees)}
					</p>
				</div>
				{pointsEarnedOnThisOrder > 0 && (
					<div className="flex items-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-accent-50)] px-3 py-2 text-[12px] text-[var(--color-accent-800)]">
						<Sparkles size={13} className="shrink-0" />
						<span>
							You&rsquo;ll earn <span className="font-semibold">{formatPoints(pointsEarnedOnThisOrder)}</span> when this order is delivered
						</span>
					</div>
				)}
			</div>

			<div className="space-y-3 border-t border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/40 p-4 md:p-5">
				{errorMessage && (
					<p
						role="alert"
						className="animate-banner-in rounded-[var(--radius-md)] border border-[var(--color-danger-200)] bg-[var(--color-danger-50)] px-3 py-2 text-[12.5px] text-[var(--color-danger-800)]"
					>
						{errorMessage}
					</p>
				)}
				{infoMessage && (
					<p className="animate-banner-in rounded-[var(--radius-md)] border border-[var(--color-accent-200)] bg-[var(--color-accent-50)] px-3 py-2 text-[12.5px] text-[var(--color-accent-800)]">
						{infoMessage}
					</p>
				)}
				<CheckoutPolicyNotice />
				<Button
					type="submit"
					variant="primary"
					size="md"
					className="cta-arrow w-full"
					disabled={!isValid || isPlacing}
					isLoading={isPlacing}
					trailingIcon={!isPlacing ? <ArrowUpRight size={16} strokeWidth={2.4} /> : undefined}
				>
					{isPlacing ? "Placing order…" : "Place order"}
				</Button>
				<p className="text-center text-[11px] text-[var(--color-ink-500)]">By placing this order you agree to be contacted for verification.</p>
			</div>
		</Card>
	);
}
