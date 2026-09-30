"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { computeCheckoutTotals, maxRedeemable, pointsEarnedFor, getPaymentMethods, CHECKOUT_TO_ORDER_PAYMENT, LOYALTY_MIN_REDEEM } from "@store/shared";
import { useCartReconciliationControls } from "@/lib/cart/useCartReconciliation";
import { getCartSnapshot } from "@/lib/cart/store";
import { useCartOfferPricing } from "@/lib/pricing/useCartOfferPricing";
import { CheckoutOfferNotices } from "@/components/shared/CheckoutOfferNotices";
import { useNavigationTransition } from "@/lib/navigation/navigationProgress";
import type { AccountAddress, AccountCustomer } from "@/lib/core/account";
import { resolvePublicErrorMessage } from "@/lib/errors/publicErrorMessage";
import { STOREFRONT_SHELL_CLASS } from "@/lib/layout/storefrontShell";
import { useCart } from "@/lib/cart/useCart";
import { cartLinesToConversionItems, trackConversion } from "@/lib/analytics/conversions";
import { stashPendingPurchase } from "@/components/telemetry/ConversionBeacons";
import {
	CheckoutHeader,
	CheckoutSignInPanel,
	ContactPanel,
	DeliveryPanel,
	EmptyCartState,
	LoyaltyPanel,
	OrderSummaryPanel,
	OrderSummaryPreview,
	PaymentPanel,
	type AddressFormState,
	type DeliveryMethod,
	type PaymentMethodId,
} from "@/app/checkout/_components/CheckoutPanels";
import { useStoreSettings } from "@store/ui";

const EMPTY_ADDRESS: AddressFormState = {
	street: "",
	area: "",
	city: "",
	postalCode: "",
	recipientPhone: "",
};

/** Profiles without a city store this placeholder — never prefill it. */
const UNSET_CITY = "—";
/** Matches the order API's minimum city length. */
const MIN_CITY_CHARS = 2;

function usableCity(city: string | undefined): string {
	const trimmed = city?.trim() ?? "";
	return trimmed === UNSET_CITY ? "" : trimmed;
}

interface CheckoutProps {
	customer: AccountCustomer | null;
}

function addressToForm(address: AccountAddress | undefined, profileCity: string | undefined, accountPhone?: string): AddressFormState {
	if (!address) {
		return { ...EMPTY_ADDRESS, city: usableCity(profileCity) };
	}
	// A saved recipient phone only matters when it differs from the account phone.
	const savedPhone = address.phoneNumber?.trim() ?? "";
	return {
		street: address.street ?? "",
		area: address.area ?? "",
		city: usableCity(address.city) || usableCity(profileCity),
		postalCode: address.postalCode ?? "",
		recipientPhone: savedPhone && savedPhone !== accountPhone?.trim() ? savedPhone : "",
	};
}

export function Checkout({ customer }: CheckoutProps) {
	const router = useRouter();
	const { startNavigation } = useNavigationTransition();
	const cart = useCart();
	const { ensureReconciled, isReconciling } = useCartReconciliationControls();
	const settings = useStoreSettings();
	const [selectedPayment, setPayment] = useState<PaymentMethodId>("bank-transfer");
	// Online card checkout was removed — only bank transfer and COD can be placed.
	const enabledPaymentMethods = useMemo(() => getPaymentMethods(settings).filter((method) => method.id !== "card"), [settings]);
	// Clamp the selection to an enabled method (derived, so it follows settings changes).
	const payment: PaymentMethodId =
		enabledPaymentMethods.length === 0 || enabledPaymentMethods.some((method) => method.id === selectedPayment)
			? selectedPayment
			: (enabledPaymentMethods[0]?.id ?? "bank-transfer");
	const { pricing, appliedOffers, isOffersLoading } = useCartOfferPricing(payment);

	const defaultAddress = customer?.addresses.find((candidate) => candidate.isDefault) ?? customer?.addresses[0];
	const [fullName, setFullName] = useState(customer?.name ?? "");
	const [phoneNumber, setPhoneNumber] = useState(customer?.phoneNumber ?? "");
	const [delivery, setDelivery] = useState<DeliveryMethod>("pickup");
	const [address, setAddress] = useState<AddressFormState>(() => addressToForm(defaultAddress, customer?.city, customer?.phoneNumber));
	const [savedAddressId, setSavedAddressId] = useState<string>(defaultAddress?.id ?? "");
	const handleSelectSavedAddress = (id: string) => {
		setSavedAddressId(id);
		const picked = customer?.addresses.find((candidate) => candidate.id === id);
		setAddress(addressToForm(picked, customer?.city, customer?.phoneNumber));
	};
	const [isPlacing, setIsPlacing] = useState<boolean>(false);
	const [shouldRedeemLoyalty, setShouldRedeemLoyalty] = useState<boolean>(false);
	const [loyaltyBalance, setLoyaltyBalance] = useState<number>(0);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	// Stable across retries of the same attempt so a double-click / flaky network
	// can't place two orders; reset only after a confirmed success.
	const idempotencyKeyRef = useRef<string | null>(null);

	// Same rounding as the order API: discount rounded first, then surcharge,
	// shipping threshold and the points cap from the rounded subtotal.
	const subtotalAfterOffersRupees = Math.max(0, cart.subtotalRupees - Math.min(cart.subtotalRupees, Math.max(0, Math.round(pricing.totalDiscount))));

	const maxPointsForOrder = useMemo(() => maxRedeemable(subtotalAfterOffersRupees, loyaltyBalance), [subtotalAfterOffersRupees, loyaltyBalance]);

	// Only send points the server will accept: panel visible, offers allow it,
	// and the cap reaches the minimum — a stale toggle must never cause a 400.
	const canRedeemLoyalty = loyaltyBalance > 0 && pricing.isLoyaltyPointsAllowed && maxPointsForOrder >= LOYALTY_MIN_REDEEM;
	const cappedPointsToUse = shouldRedeemLoyalty && canRedeemLoyalty ? maxPointsForOrder : 0;

	const totals = useMemo(() => {
		const computed = computeCheckoutTotals({
			subtotalRupees: cart.subtotalRupees,
			offerDiscountRupees: pricing.totalDiscount,
			isCashOnDelivery: payment === "cod",
			codSurchargePercent: settings.codSurchargePercent,
			isCourierDelivery: delivery === "delivery",
			freeDeliveryThresholdRupees: settings.freeDeliveryThresholdRupees,
			courierFlatFeeRupees: settings.courierFlatFeeRupees,
			offerGrantsFreeShipping: pricing.freeShipping,
			pointsRedeemed: cappedPointsToUse,
		});
		return {
			itemCount: cart.itemCount,
			subtotalRupees: cart.subtotalRupees,
			offersDiscountRupees: computed.offerDiscountRupees,
			paymentSurchargeRupees: computed.paymentSurchargeRupees,
			deliveryRupees: computed.shippingRupees,
			pointsRedeemedRupees: computed.pointsRedeemedRupees,
			totalRupees: computed.totalRupees,
		};
	}, [
		cart.itemCount,
		cart.subtotalRupees,
		pricing.totalDiscount,
		delivery,
		payment,
		cappedPointsToUse,
		pricing.freeShipping,
		settings.codSurchargePercent,
		settings.freeDeliveryThresholdRupees,
		settings.courierFlatFeeRupees,
	]);

	const pointsEarnedOnThisOrder = pointsEarnedFor(totals.totalRupees, settings.loyaltyEarnPercent);

	const isAddressValid = delivery === "pickup" || (address.street.trim().length >= 2 && address.city.trim().length >= MIN_CITY_CHARS);

	const isPricingReady = !isOffersLoading;
	const hasPaymentMethod = enabledPaymentMethods.length > 0;

	const isValid = !cart.isEmpty && fullName.trim().length > 1 && phoneNumber.trim().length >= 7 && isAddressValid && isPricingReady && hasPaymentMethod;
	// The submit button stays enabled while fields are incomplete so a submit can
	// announce the problems and focus the first invalid field (A20).
	const canAttemptSubmit = !cart.isEmpty && isPricingReady && hasPaymentMethod;
	const [fieldErrors, setFieldErrors] = useState<{ fullName?: string; street?: string; city?: string }>({});
	const fullNameRef = useRef<HTMLInputElement>(null);
	const streetRef = useRef<HTMLInputElement>(null);
	const cityRef = useRef<HTMLInputElement>(null);

	/** Returns true when the form fields are valid; otherwise shows errors and focuses the first invalid field. */
	const validateFields = (): boolean => {
		const nextErrors = {
			fullName: fullName.trim().length > 1 ? undefined : "Enter the full name for this order.",
			street: delivery === "pickup" || address.street.trim().length >= 2 ? undefined : "Enter the delivery address (house, street, area).",
			city: delivery === "pickup" || address.city.trim().length >= MIN_CITY_CHARS ? undefined : "Enter the delivery city.",
		};
		setFieldErrors(nextErrors);
		const firstInvalid = nextErrors.fullName ? fullNameRef : nextErrors.street ? streetRef : nextErrors.city ? cityRef : null;
		if (firstInvalid) {
			firstInvalid.current?.focus();
			return false;
		}
		return true;
	};

	// InitiateCheckout once per checkout visit (signed-in, non-empty cart).
	const hasTrackedCheckoutRef = useRef(false);
	useEffect(() => {
		if (hasTrackedCheckoutRef.current || !customer?.id || cart.isEmpty) {
			return;
		}
		hasTrackedCheckoutRef.current = true;
		trackConversion({ name: "initiate_checkout", items: cartLinesToConversionItems(getCartSnapshot().items) });
	}, [customer?.id, cart.isEmpty]);

	const lookupLoyalty = async () => {
		try {
			const response = await fetch("/api/loyalty-balance", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
			});
			if (!response.ok) {
				// Intentionally best-effort: without a balance the redeem UI just stays hidden.
				return;
			}
			const data = (await response.json()) as { isMember: boolean; balance: number };
			setLoyaltyBalance(data.isMember ? data.balance : 0);
		} catch {
			// Network errors are non-fatal — checkout continues without loyalty.
		}
	};

	useEffect(() => {
		if (!customer?.id) {
			return;
		}
		const timeoutId = window.setTimeout(() => {
			void lookupLoyalty();
		}, 0);
		return () => window.clearTimeout(timeoutId);
	}, [customer?.id]);

	const handlePlaceOrder = async () => {
		if (isPlacing || isReconciling || !validateFields()) {
			return;
		}
		if (!isValid) {
			return;
		}
		setErrorMessage(null);
		setIsPlacing(true);
		if (!idempotencyKeyRef.current) {
			idempotencyKeyRef.current = crypto.randomUUID();
		}
		try {
			const reconciled = await ensureReconciled();
			if (!reconciled) {
				setErrorMessage("Your cart could not be refreshed. Check your connection and try again.");
				setIsPlacing(false);
				return;
			}
			const freshItems = getCartSnapshot().items;
			if (freshItems.length === 0) {
				setErrorMessage("Your cart is empty. Add items from the shop before placing an order.");
				setIsPlacing(false);
				return;
			}
			const response = await fetch("/api/orders", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					customer: { name: fullName },
					delivery: delivery === "delivery" ? "courier" : "pickup",
					payment: CHECKOUT_TO_ORDER_PAYMENT[payment],
					address:
						delivery === "delivery"
							? {
									recipientName: fullName,
									street: address.street || undefined,
									area: address.area.trim() || undefined,
									city: address.city.trim() || undefined,
									postalCode: address.postalCode.trim() || undefined,
									phoneNumber: address.recipientPhone.trim() || undefined,
								}
							: undefined,
					items: freshItems.map((line) => ({
						productId: line.productId,
						variantId: line.variantId,
						quantity: line.quantity,
						gradeSlug: line.gradeSlug,
						attributes: line.attributes ?? {},
						...(line.appliedOffer
							? {
									appliedOfferId: line.appliedOffer.id,
									appliedOfferLockedAt: line.appliedOffer.lockedAt,
								}
							: line.appliedOfferId
								? { appliedOfferId: line.appliedOfferId }
								: {}),
					})),
					loyalty: {
						redeemPoints: cappedPointsToUse,
					},
					idempotencyKey: idempotencyKeyRef.current,
				}),
			});

			if (!response.ok) {
				const data = (await response.json().catch(() => null)) as { error?: string } | null;
				setErrorMessage(data?.error ?? "Could not place your order. Please try again.");
				setIsPlacing(false);
				return;
			}

			const data = (await response.json()) as {
				orderNumber: string;
				totalRupees?: number;
				pointsEarned?: number;
				pointsRedeemed?: number;
			};

			stashPendingPurchase(data.orderNumber, cartLinesToConversionItems(freshItems));
			cart.clear();
			const params = new URLSearchParams({
				order: data.orderNumber,
				payment,
				total: String(data.totalRupees ?? totals.totalRupees),
				earned: String(data.pointsEarned ?? pointsEarnedOnThisOrder),
			});
			const serverRedeemed = data.pointsRedeemed ?? cappedPointsToUse;
			if (serverRedeemed > 0) {
				params.set("redeemed", String(serverRedeemed));
			}
			// Order confirmed — the next placement should get a fresh key.
			idempotencyKeyRef.current = null;
			const url = `/checkout/success?${params.toString()}`;
			startNavigation(() => router.push(url));
		} catch (error) {
			setErrorMessage(resolvePublicErrorMessage(error, "Could not place your order. Please try again."));
			setIsPlacing(false);
		}
	};

	if (cart.isEmpty) {
		return <EmptyCartState />;
	}

	if (!customer) {
		return (
			<div className={`${STOREFRONT_SHELL_CLASS} pb-24 pt-4 md:pb-16 md:pt-10`}>
				<CheckoutHeader />
				<div className="reveal mt-4 md:mt-5">
					<CheckoutOfferNotices appliedOffers={appliedOffers} />
				</div>
				<div className="mt-5 grid gap-6 md:mt-8 md:grid-cols-[minmax(0,1fr)_360px] lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-8">
					<div className="reveal">
						<CheckoutSignInPanel />
					</div>
					<aside className="space-y-3 md:space-y-4">
						<div className="reveal">
							<OrderSummaryPreview totals={totals} delivery={delivery} payment={payment} />
						</div>
					</aside>
				</div>
			</div>
		);
	}

	return (
		<form
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				void handlePlaceOrder();
			}}
			className={`${STOREFRONT_SHELL_CLASS} pb-24 pt-4 md:pb-16 md:pt-10`}
		>
			<CheckoutHeader />

			<div className="reveal mt-4 md:mt-5">
				<CheckoutOfferNotices appliedOffers={appliedOffers} />
			</div>

			<div className="mt-5 grid gap-6 md:mt-8 md:grid-cols-[1fr_360px] lg:grid-cols-[1fr_400px] lg:gap-8">
				<div className="reveal-stagger space-y-3 md:space-y-4">
					<div className="reveal">
						<ContactPanel
							fullName={fullName}
							phoneNumber={phoneNumber}
							onFullName={setFullName}
							isPlacing={isPlacing}
							fullNameError={fieldErrors.fullName}
							fullNameRef={fullNameRef}
						/>
					</div>
					<div className="reveal">
						<DeliveryPanel
							delivery={delivery}
							onChange={setDelivery}
							address={address}
							onAddressChange={setAddress}
							isPlacing={isPlacing}
							savedAddresses={customer.addresses}
							selectedSavedAddressId={savedAddressId}
							onSelectSavedAddress={handleSelectSavedAddress}
							fieldErrors={fieldErrors}
							streetRef={streetRef}
							cityRef={cityRef}
						/>
					</div>
					<div className="reveal">
						<PaymentPanel payment={payment} onChange={setPayment} isPlacing={isPlacing} totalRupees={totals.totalRupees} paymentSurchargeRupees={totals.paymentSurchargeRupees} />
					</div>
				</div>

				<aside className="reveal-stagger space-y-3 md:space-y-4">
					{loyaltyBalance > 0 && (
						<div className="reveal">
							<LoyaltyPanel
								balance={loyaltyBalance}
								maxPointsForOrder={maxPointsForOrder}
								shouldRedeemLoyalty={shouldRedeemLoyalty}
								onToggle={setShouldRedeemLoyalty}
								isAllowedWithOffers={pricing.isLoyaltyPointsAllowed}
							/>
						</div>
					)}
					<div className="reveal">
						<OrderSummaryPanel
							totals={totals}
							payment={payment}
							delivery={delivery}
							isPlacing={isPlacing || isReconciling}
							isValid={canAttemptSubmit && !isReconciling}
							pointsEarnedOnThisOrder={pointsEarnedOnThisOrder}
							pointsRedeemed={cappedPointsToUse}
							errorMessage={errorMessage}
							infoMessage={!hasPaymentMethod ? "Checkout is paused — no payment methods are enabled. Contact the store." : isOffersLoading ? "Updating offers and delivery…" : null}
						/>
					</div>
				</aside>
			</div>
		</form>
	);
}
