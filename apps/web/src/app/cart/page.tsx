import type { Metadata } from "next";
import { Cart } from "@/app/cart/_components/Cart";

export const metadata: Metadata = {
	title: "Cart",
	// Private / per-session page — keep out of search results.
	robots: { index: false, follow: false },
	description: "Review the items in your cart before heading to checkout.",
};

export default function CartPage() {
	return <Cart />;
}
