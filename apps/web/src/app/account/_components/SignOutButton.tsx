"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";

import { setSignedIn } from "@/lib/auth/useIsSignedIn";
import { clearCart } from "@/lib/cart/store";
import { resetWishlist } from "@/lib/wishlist/useWishlist";

const BUTTON_CLASS =
	"tap inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-3 text-[12.5px] font-semibold text-[var(--color-ink-700)] hover:border-[var(--color-ink-300)] disabled:opacity-50 disabled:cursor-not-allowed";

/**
 * Sign-out is a same-origin POST form (A27): the browser submits it as a
 * full document navigation, which clears the httpOnly session + chat
 * cookies server-side and drops every client cache from the session.
 * Client state (cart, signed-in flag, wishlist) is cleared first.
 */
export function SignOutForm({ redirectTo = "/" }: { redirectTo?: string }) {
	const [isSigningOut, setIsSigningOut] = useState(false);

	async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = event.currentTarget;
		setIsSigningOut(true);
		clearCart();
		setSignedIn(false);
		resetWishlist();
		try {
			await signOut({ redirect: false });
		} catch {
			// The server route clears the cookies regardless.
		}
		form.submit();
	}

	return (
		<form method="post" action="/account/sign-out" onSubmit={(event) => void handleSubmit(event)}>
			<input type="hidden" name="to" value={redirectTo} />
			<button type="submit" disabled={isSigningOut} className={BUTTON_CLASS}>
				{isSigningOut ? <span className="block size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden /> : <LogOut size={13} aria-hidden />}
				{isSigningOut ? "Signing out…" : "Sign out"}
			</button>
		</form>
	);
}

/** Account-header sign-out control. */
export function SignOutButton() {
	return <SignOutForm redirectTo="/" />;
}
