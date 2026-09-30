import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { OrderDetail } from "@/app/account/_components/OrderDetail";
import { getVerifiedCustomer } from "@/lib/server/customerSession";
import { getAccountOrder } from "@/lib/core/account";

interface OrderDetailPageProps {
	params: Promise<{ id: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: OrderDetailPageProps): Promise<Metadata> {
	const { id } = await params;
	return {
		title: `Order ${id}`,
		// Private / per-session page — keep out of search results.
		robots: { index: false, follow: false },
		description: `Track your order ${id}.`,
	};
}

export default async function OrderDetailPage({ params }: OrderDetailPageProps) {
	const { id } = await params;
	const customer = await getVerifiedCustomer();
	if (!customer) {
		redirect("/account/sign-out");
	}
	const order = await getAccountOrder(customer.id, id);
	if (!order) {
		notFound();
	}
	return <OrderDetail order={order} />;
}
