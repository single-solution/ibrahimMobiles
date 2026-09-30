"use client";

import { MessageCircle } from "lucide-react";
import { buildPaymentInstructions, buildWhatsAppLink, CHECKOUT_TO_ORDER_PAYMENT, type OrderPaymentMethod, type PaymentMethodId } from "@store/shared";
import { Card } from "@/components/ui/Card";
import { useStoreSettings } from "@store/ui";

interface PaymentInstructionsCardProps {
	payment: OrderPaymentMethod | PaymentMethodId;
	orderNumber: string;
	totalRupees: number;
	isPaymentComplete?: boolean;
}

function resolveOrderPayment(payment: OrderPaymentMethod | PaymentMethodId): OrderPaymentMethod {
	if (payment === "bank-transfer" || payment === "card" || payment === "cod") {
		return CHECKOUT_TO_ORDER_PAYMENT[payment];
	}
	return payment;
}

export function PaymentInstructionsCard({ payment, orderNumber, totalRupees, isPaymentComplete = true }: PaymentInstructionsCardProps) {
	const settings = useStoreSettings();
	const orderPayment = resolveOrderPayment(payment);
	const isAwaitingPayment = orderPayment !== "cod" && !isPaymentComplete;

	const copy = buildPaymentInstructions({
		payment: orderPayment,
		orderNumber,
		totalRupees,
		supportPhone: settings.supportPhone,
		bankTransfer: {
			bankName: settings.bankName,
			accountTitle: settings.bankAccountTitle,
			accountNumber: settings.bankAccountNumber,
			iban: settings.bankIban,
		},
		isPaymentComplete,
	});

	return (
		<Card className="overflow-hidden">
			<div
				className={
					isAwaitingPayment
						? "border-b border-[var(--color-ink-100)] bg-[var(--color-warn-50)] px-4 py-3 md:px-5"
						: "border-b border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/60 px-4 py-3 md:px-5"
				}
			>
				<p
					className={
						isAwaitingPayment
							? "text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--color-warn-800)]"
							: "text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]"
					}
				>
					{isAwaitingPayment ? "Payment required" : "Next step"}
				</p>
				<p className="mt-1 text-[15px] font-semibold text-[var(--color-ink-900)]">{copy.title}</p>
			</div>
			<ol className="list-decimal space-y-2.5 p-4 pl-8 text-[13px] leading-snug text-[var(--color-ink-700)] md:p-5 md:pl-9">
				{copy.steps.map((step) => (
					<li key={step} className="max-w-prose">
						{step}
					</li>
				))}
			</ol>
			<div className="space-y-2 border-t border-[var(--color-ink-100)] p-4 md:p-5">
				<a
					href={buildWhatsAppLink(copy.whatsappPrefill, settings.whatsappNumber)}
					target="_blank"
					rel="noopener noreferrer"
					className="tap inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-whatsapp)] py-2.5 text-[13px] font-semibold text-[var(--color-on-dark)] hover:bg-[var(--color-whatsapp-dark)]"
				>
					<MessageCircle size={15} />
					Message us on WhatsApp
				</a>
			</div>
		</Card>
	);
}
