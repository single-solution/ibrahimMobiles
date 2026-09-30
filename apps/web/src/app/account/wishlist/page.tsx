import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Heart } from "lucide-react";

import { ProductCard } from "@/components/shared/ProductCard";
import { getProductsByIds } from "@/lib/core/queries";
import { STOREFRONT_SHELL_CLASS } from "@/lib/layout/storefrontShell";
import { getVerifiedCustomer } from "@/lib/server/customerSession";
import { getCustomerWishlist } from "@/lib/wishlist/wishlistServer";

export const metadata: Metadata = {
	title: "Your wishlist",
	// Private / per-session page — keep out of search results.
	robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function WishlistPage() {
	const customer = await getVerifiedCustomer();
	if (!customer) {
		redirect("/account/sign-in?next=%2Faccount%2Fwishlist");
	}
	const entries = await getCustomerWishlist(customer.id);
	const products = await getProductsByIds(entries.map((entry) => entry.productId));
	return (
		<div className={`${STOREFRONT_SHELL_CLASS} pb-24 pt-6 md:pb-16 md:pt-10`}>
			<p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-accent-700)]">
				<Link href="/account" className="hover:underline">
					Your account
				</Link>
			</p>
			<h1 className="mt-1 font-headline text-page-title font-semibold text-[var(--color-ink-900)]">Wishlist</h1>
			<p className="mt-1 text-[13px] text-[var(--color-ink-500)]">Items you saved with the heart. Tap it again to remove one.</p>
			{products.length === 0 ? (
				<div className="mt-8 rounded-[var(--radius-lg)] border border-dashed border-[var(--color-ink-200)] px-5 py-12 text-center">
					<Heart size={22} aria-hidden className="mx-auto text-[var(--color-ink-400)]" />
					<p className="mt-3 text-sm font-semibold text-[var(--color-ink-900)]">Nothing saved yet</p>
					<p className="mt-1 text-[13px] text-[var(--color-ink-500)]">Tap the heart on any product to keep it here.</p>
					<Link href="/" className="mt-4 inline-block text-[13px] font-semibold text-[var(--color-accent-700)] hover:underline">
						Browse the store
					</Link>
				</div>
			) : (
				<ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-5 lg:grid-cols-4">
					{products.map((product) => (
						<li key={product.id} className="h-full">
							<ProductCard product={product} />
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
