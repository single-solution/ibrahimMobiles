import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getIntegrationSettings, getStoreSettings } from "@store/db";
import { orderPaymentToCheckoutId } from "@store/shared";
import { isCustomerWhatsAppNotificationsActive } from "@store/shared/server";

import { CheckoutSuccess } from "@/app/checkout/_components/CheckoutSuccess";
import { PurchaseConversionBeacon } from "@/components/telemetry/ConversionBeacons";
import { getVerifiedCustomer } from "@/lib/server/customerSession";
import { getAccountOrder } from "@/lib/core/account";

export const metadata: Metadata = {
	title: "Order placed",
	// Private / per-session page — keep out of search results.
	robots: { index: false, follow: false },
	description: "Your order details and next steps.",
};

export const dynamic = "force-dynamic";

interface CheckoutSuccessPageProps {
	searchParams: Promise<{
		order?: string | string[];
	}>;
}

export default async function CheckoutSuccessPage({ searchParams }: CheckoutSuccessPageProps) {
	const params = await searchParams;
	const orderNumber = typeof params.order === "string" ? params.order.trim() : "";

	const customer = await getVerifiedCustomer();
	if (!customer) {
		if (orderNumber) {
			redirect(`/account/sign-in?next=${encodeURIComponent(`/checkout/success?order=${encodeURIComponent(orderNumber)}`)}`);
		}
		redirect("/account/sign-in");
	}

	if (!orderNumber) {
		redirect("/account#orders");
	}

	const [order, settings, integration] = await Promise.all([getAccountOrder(customer.id, orderNumber), getStoreSettings(), getIntegrationSettings()]);
	if (!order) {
		redirect("/account#orders");
	}
	const isWhatsAppUpdatesActive = isCustomerWhatsAppNotificationsActive(settings, integration);

	return (
		<>
			<PurchaseConversionBeacon orderNumber={order.orderNumber} totalRupees={order.totals.totalRupees} />
			<CheckoutSuccess
				orderNumber={order.orderNumber}
				payment={orderPaymentToCheckoutId(order.payment) ?? order.payment}
				totalRupees={order.totals.totalRupees}
				pointsEarned={order.pointsEarned}
				pointsRedeemed={order.pointsRedeemed}
				orderStatus={order.status}
				codAdvanceRupees={order.codAdvanceRupees}
				delivery={order.delivery}
				isWhatsAppUpdatesActive={isWhatsAppUpdatesActive}
			/>
		</>
	);
}
