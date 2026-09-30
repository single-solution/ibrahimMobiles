"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BankTransferPaymentGuide } from "@/app/checkout/_components/BankTransferPaymentGuide";
import { CodPaymentGuide } from "@/app/checkout/_components/CodPaymentGuide";
import { ArrowLeft, ArrowUpRight, Banknote, Building2, CreditCard, Phone, ShieldCheck, ShoppingBag, Store, Truck, User } from "lucide-react";
import { formatPrice, getPaymentMethods, type PaymentMethodId } from "@store/shared";
import { PhoneOtp } from "@/app/account/_components/PhoneOtp";
import { Card } from "@/components/ui/Card";
import { ChoiceTile, Field, PanelHeader } from "@/app/checkout/_components/CheckoutPrimitives";
import { useStoreSettings } from "@store/ui";
import { useCart } from "@/lib/cart/useCart";
import { buildWhatsAppOrderMessage } from "@/lib/cart/whatsAppOrderMessage";

export type DeliveryMethod = "pickup" | "delivery";
export type { PaymentMethodId };

export interface AddressFormState {
	street: string;
	/** Optional neighbourhood / sector. */
	area: string;
	/** Required for courier delivery. */
	city: string;
	/** Optional. */
	postalCode: string;
	/** Optional — someone else receiving the parcel. Blank = the account phone. */
	recipientPhone: string;
}

/** A saved address the customer can pick at checkout. */
export interface SavedAddressOption {
	id: string;
	label?: string;
	street?: string;
	area?: string;
	city: string;
}

export function EmptyCartState() {
	return (
		<div className="reveal mx-auto max-w-xl px-6 py-24 text-center">
			<span className="grid mx-auto mb-4 size-12 place-items-center rounded-full bg-[var(--color-canvas-deep)] text-[var(--color-ink-500)]">
				<ShoppingBag size={20} />
			</span>
			<h1 className="font-headline text-3xl font-semibold tracking-tight text-[var(--color-ink-900)]">Your cart is empty</h1>
			<p className="mx-auto mt-3 max-w-prose text-[14px] text-[var(--color-ink-600)]">Browse the shop, add a product to your cart, then come back here to check out.</p>
			<Link
				href="/"
				className="cta-arrow tap mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-[var(--color-accent-500)] px-5 text-[14px] font-semibold text-[var(--color-ink-900)] hover:bg-[var(--color-accent-600)]"
			>
				Visit the shop
				<ArrowUpRight size={16} strokeWidth={2.4} />
			</Link>
		</div>
	);
}

export function CheckoutHeader() {
	const settings = useStoreSettings();
	return (
		<div className="reveal flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
			<div>
				<Link href="/" className="cta-arrow tap inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-ink-500)] hover:text-[var(--color-ink-800)]">
					<ArrowLeft size={13} />
					Back to shop
				</Link>
				<h1 className="mt-2 font-headline text-page-title font-semibold text-[var(--color-ink-900)]">Checkout</h1>
				<p className="mt-1 max-w-prose text-[13px] text-[var(--color-ink-500)] md:text-sm">Confirm your contact, address and payment — we&rsquo;ll do the rest.</p>
			</div>
			<div className="hidden items-center gap-2 rounded-full bg-[var(--color-success-50)] px-3 py-1.5 text-[12px] font-semibold text-[var(--color-success-800)] md:inline-flex">
				<ShieldCheck size={13} />
				Secure · {settings.moneybackDays}-day moneyback
			</div>
		</div>
	);
}

export function CheckoutSignInPanel() {
	const router = useRouter();
	const cart = useCart();
	const { siteName } = useStoreSettings();
	const whatsAppOrderMessage = cart.items.length > 0 ? buildWhatsAppOrderMessage(cart.items, siteName) : undefined;

	return (
		<Card className="p-5 md:p-6">
			<PanelHeader icon={<ShieldCheck size={14} />} eyebrow="Sign in required" title="Verify your WhatsApp to checkout" />
			<p className="mt-2 max-w-prose text-[13px] text-[var(--color-ink-500)]">
				We use your WhatsApp number for order updates, dispatch videos, and to keep your order history in one account.
			</p>
			<div className="mt-5">
				<PhoneOtp phoneSubmitLabel="Send OTP" codeSubmitLabel="Verify and continue" onVerified={() => router.refresh()} whatsAppOrderMessage={whatsAppOrderMessage} />
			</div>
		</Card>
	);
}

export interface ContactPanelProps {
	fullName: string;
	phoneNumber: string;
	onFullName: (value: string) => void;
	isPlacing?: boolean;
	fullNameError?: string | null;
	fullNameRef?: React.Ref<HTMLInputElement>;
}

export function ContactPanel({ fullName, phoneNumber, onFullName, isPlacing, fullNameError, fullNameRef }: ContactPanelProps) {
	return (
		<Card className="p-4 md:p-5">
			<PanelHeader icon={<User size={14} />} eyebrow="01 · Contact" title="Who is this order for?" />
			<div className="reveal-stagger mt-4 grid gap-3 md:grid-cols-2">
				<div className="reveal">
					<Field
						label="Full name"
						value={fullName}
						onChange={onFullName}
						icon={<User size={14} />}
						autoComplete="name"
						isRequired
						minLength={2}
						isLoading={isPlacing}
						disabled={isPlacing}
						error={fullNameError}
						inputRef={fullNameRef}
					/>
				</div>
				<div className="reveal">
					<Field
						label="WhatsApp number"
						value={phoneNumber}
						onChange={() => undefined}
						icon={<Phone size={14} />}
						autoComplete="tel"
						inputMode="tel"
						isReadOnly
						isLoading={isPlacing}
						disabled={isPlacing}
					/>
				</div>
			</div>
		</Card>
	);
}

export interface DeliveryPanelProps {
	delivery: DeliveryMethod;
	onChange: (value: DeliveryMethod) => void;
	address: AddressFormState;
	onAddressChange: (next: AddressFormState) => void;
	isPlacing?: boolean;
	/** Shown as a picker when the customer has more than one saved address. */
	savedAddresses?: SavedAddressOption[];
	selectedSavedAddressId?: string;
	onSelectSavedAddress?: (id: string) => void;
	/** Submit-time validation messages (A20). */
	fieldErrors?: { street?: string; city?: string };
	streetRef?: React.Ref<HTMLInputElement>;
	cityRef?: React.Ref<HTMLInputElement>;
}

function savedAddressLabel(address: SavedAddressOption): string {
	const line = [address.street, address.area, address.city && address.city !== "—" ? address.city : ""].filter(Boolean).join(", ");
	return address.label?.trim() ? `${address.label.trim()} — ${line}` : line;
}

export function DeliveryPanel({
	delivery,
	onChange,
	address,
	onAddressChange,
	isPlacing,
	savedAddresses = [],
	selectedSavedAddressId,
	onSelectSavedAddress,
	fieldErrors,
	streetRef,
	cityRef,
}: DeliveryPanelProps) {
	const settings = useStoreSettings();
	const { globalDeliveryNote, courierFlatFeeRupees, freeDeliveryThresholdRupees } = settings;
	const courierFeeLabel = formatPrice(courierFlatFeeRupees);
	const courierSubtitle = globalDeliveryNote
		? `Nationwide tracked courier · ${globalDeliveryNote}`
		: freeDeliveryThresholdRupees > 0
			? `Nationwide tracked courier · free above ${formatPrice(freeDeliveryThresholdRupees)}`
			: "Nationwide tracked courier";
	return (
		<Card className="p-4 md:p-5">
			<PanelHeader icon={<Truck size={14} />} eyebrow="02 · Delivery" title="How should we get this to you?" />
			<div className="reveal-stagger mt-4 grid gap-2 md:grid-cols-2">
				<div className="reveal">
					<ChoiceTile
						icon={<Store size={15} />}
						title="Pickup at our store"
						subtitle={`${settings.storeAddressLine1} · ${settings.storeHours}`}
						tag="Free"
						tagTone="success"
						isSelected={delivery === "pickup"}
						onSelect={() => onChange("pickup")}
						disabled={isPlacing}
					/>
				</div>
				<div className="reveal">
					<ChoiceTile
						icon={<Truck size={15} />}
						title="Door delivery"
						subtitle={courierSubtitle}
						tag={courierFeeLabel}
						isSelected={delivery === "delivery"}
						onSelect={() => onChange("delivery")}
						disabled={isPlacing}
					/>
				</div>
			</div>

			{delivery === "delivery" && (
				<div className="reveal-stagger mt-4">
					{savedAddresses.length > 1 && onSelectSavedAddress ? (
						<div className="reveal mb-3">
							<label className="block text-[12px] font-semibold text-[var(--color-ink-700)]" htmlFor="checkout-saved-address">
								Saved addresses
							</label>
							<select
								id="checkout-saved-address"
								className="mt-1.5 w-full rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-3 py-2.5 text-[14px] text-[var(--color-ink-900)]"
								value={selectedSavedAddressId ?? ""}
								onChange={(event) => onSelectSavedAddress(event.target.value)}
								disabled={isPlacing}
							>
								{savedAddresses.map((saved) => (
									<option key={saved.id} value={saved.id}>
										{savedAddressLabel(saved)}
									</option>
								))}
								<option value="">Use a different address</option>
							</select>
						</div>
					) : null}
					<div className="reveal">
						<Field
							label="Delivery address"
							value={address.street}
							onChange={(value) => onAddressChange({ ...address, street: value })}
							placeholder="House / flat, street, area"
							autoComplete="shipping street-address"
							isRequired
							minLength={2}
							isLoading={isPlacing}
							disabled={isPlacing}
							error={fieldErrors?.street}
							inputRef={streetRef}
						/>
					</div>
					<div className="reveal mt-3">
						<Field
							label="Area / sector (optional)"
							value={address.area}
							onChange={(value) => onAddressChange({ ...address, area: value })}
							placeholder="e.g. DHA Phase 5"
							autoComplete="shipping address-level3"
							maxLength={120}
							disabled={isPlacing}
						/>
					</div>
					<div className="reveal mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
						<Field
							label="City"
							value={address.city}
							onChange={(value) => onAddressChange({ ...address, city: value })}
							placeholder="e.g. Lahore"
							autoComplete="shipping address-level2"
							isRequired
							minLength={2}
							maxLength={80}
							disabled={isPlacing}
							error={fieldErrors?.city}
							inputRef={cityRef}
						/>
						<Field
							label="Postal code (optional)"
							value={address.postalCode}
							onChange={(value) => onAddressChange({ ...address, postalCode: value })}
							autoComplete="shipping postal-code"
							inputMode="numeric"
							maxLength={16}
							disabled={isPlacing}
						/>
					</div>
					<div className="reveal mt-3">
						<Field
							label="Recipient phone (optional)"
							value={address.recipientPhone}
							onChange={(value) => onAddressChange({ ...address, recipientPhone: value })}
							placeholder="Only if someone else receives the parcel"
							autoComplete="shipping tel"
							inputMode="tel"
							maxLength={32}
							disabled={isPlacing}
						/>
					</div>
				</div>
			)}
		</Card>
	);
}

export interface PaymentPanelProps {
	payment: PaymentMethodId;
	onChange: (id: PaymentMethodId) => void;
	isPlacing?: boolean;
	totalRupees: number;
	paymentSurchargeRupees: number;
}

export function PaymentPanel({ payment, onChange, isPlacing, totalRupees, paymentSurchargeRupees }: PaymentPanelProps) {
	const settings = useStoreSettings();
	const paymentMethods = getPaymentMethods(settings);
	const codSurchargePercent = Math.max(0, settings.codSurchargePercent);
	return (
		<Card className="p-4 md:p-5">
			<PanelHeader icon={<CreditCard size={14} />} eyebrow="03 · Payment" title="How would you like to pay?" />
			<div className="reveal-stagger mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
				{paymentMethods.map((method) => {
					const Icon = method.id === "cod" ? Banknote : method.id === "bank-transfer" ? Building2 : CreditCard;
					return (
						<div key={method.id} className="reveal">
							<ChoiceTile
								icon={<Icon size={15} />}
								title={method.label}
								subtitle={method.note}
								tag={method.id === "cod" && codSurchargePercent > 0 ? `+${codSurchargePercent}%` : undefined}
								tagTone={method.id === "cod" && codSurchargePercent > 0 ? "default" : "success"}
								isSelected={payment === method.id}
								onSelect={() => onChange(method.id)}
								disabled={isPlacing}
							/>
						</div>
					);
				})}
			</div>
			{payment === "bank-transfer" ? <BankTransferPaymentGuide totalRupees={totalRupees} /> : null}
			{payment === "cod" ? <CodPaymentGuide totalRupees={totalRupees} surchargeRupees={paymentSurchargeRupees} /> : null}
		</Card>
	);
}

export {
	CheckoutErrorMessage,
	ChoiceTile,
	Field,
	PanelHeader,
	SummaryRow,
	type ChoiceTileProps,
	type FieldProps,
	type PanelHeaderProps,
	type SummaryRowProps,
} from "@/app/checkout/_components/CheckoutPrimitives";
export { LoyaltyPanel, OrderSummaryPanel, OrderSummaryPreview, type LoyaltyPanelProps, type OrderSummaryPanelProps } from "@/app/checkout/_components/CheckoutSummaryPanels";
