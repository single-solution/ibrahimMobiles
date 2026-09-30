import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { OrderDetail } from "@/app/account/_components/OrderDetail";
import { getVerifiedCustomer } from "@/lib/server/customerSession";
import { getAccountOrder } from "@/lib/core/account";
import { OrderReviews } from "@/app/account/_components/OrderReviews";
import { getOrderReviewState } from "@/lib/reviews/orderReviews";
import { getOrderReturnsView } from "@/lib/returns/accountReturns";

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
	const [order, returns, reviewState] = await Promise.all([
		getAccountOrder(customer.id, id),
		getOrderReturnsView(customer.id, id),
		getOrderReviewState(customer.id, id).catch(() => null),
	]);
	if (!order) {
		notFound();
	}
	return (
		<>
			<OrderDetail order={order} returns={returns} />
			{reviewState ? <OrderReviews state={reviewState} /> : null}
		</>
	);
}
