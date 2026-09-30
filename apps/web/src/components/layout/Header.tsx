"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { classNames } from "@store/shared";
import { Search, ShoppingBag, User } from "lucide-react";
import { BrandLockup } from "@/components/layout/BrandLockup";
import { useCart } from "@/lib/cart/useCart";
import { usePrefetchOnIntent } from "@/lib/navigation/usePrefetchOnIntent";
import { useIsSignedIn } from "@/lib/auth/useIsSignedIn";
import { useShopHref } from "@/lib/core/storefrontReferenceContext";
import { DESKTOP_MEDIA_QUERY, useBreakpointActive } from "@/components/layout/useBreakpointActive";
import { useStoreSettings } from "@store/ui";

/* The cart popover (offer pricing, line steppers, portal) is only needed once
   the visitor opens it — load its chunk on first intent instead of shipping
   it in the shell bundle (which also hydrates on mobile, where the header is
   `hidden`). */
const loadCartDropdown = () => import("@/app/cart/_components/CartDropdown").then((module) => module.CartDropdown);
const CartDropdown = dynamic(loadCartDropdown, { ssr: false });

/** Visible keyboard focus ring shared by the header controls. */
const FOCUS_RING =
	"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ink-900)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-canvas)]";

const NAV_LINKS = [
	{ matchBase: "/", label: "Home" },
	{ matchBase: "/deals", label: "Deals" },
	{ matchBase: "/about", label: "About" },
] as const;

function isNavActive(matchBase: string, pathname: string, catalogHomeHref: string): boolean {
	if (matchBase === "/") {
		return pathname === "/" || pathname === catalogHomeHref;
	}
	return pathname === matchBase || pathname.startsWith(`${matchBase}/`);
}

interface HeaderProps {
	onOpenSearch: () => void;
}

export function Header({ onOpenSearch }: HeaderProps) {
	const [isScrolled, setIsScrolled] = useState(false);
	const [isCartOpen, setIsCartOpen] = useState(false);
	// Stays true after the first open so the dropdown keeps its exit animation.
	const [hasOpenedCart, setHasOpenedCart] = useState(false);
	const cart = useCart();
	const pathname = usePathname() ?? "/";
	const catalogHomeHref = useShopHref();
	const { siteName, brandLogoLight, brandLogoDark } = useStoreSettings();

	// This header is `hidden md:block`: on phones it stays inert (no scroll
	// listener, no session-backed account link) — see `useBreakpointActive`.
	const isActive = useBreakpointActive(DESKTOP_MEDIA_QUERY);

	useEffect(() => {
		if (!isActive) {
			return;
		}
		const handleScroll = () => {
			setIsScrolled(window.scrollY > 4);
		};
		handleScroll();
		window.addEventListener("scroll", handleScroll, { passive: true });
		return () => window.removeEventListener("scroll", handleScroll);
	}, [isActive]);

	// Close the cart whenever the visitor navigates (adjust state on
	// pathname change during render — no effect round-trip).
	const [cartPathname, setCartPathname] = useState(pathname);
	if (cartPathname !== pathname) {
		setCartPathname(pathname);
		setIsCartOpen(false);
	}

	return (
		<header
			data-scrolled={isScrolled ? "true" : "false"}
			/* `.scroll-header` (in globals.css) owns the frosted-glass look:
           real `backdrop-filter` + a near-transparent canvas tint at the
           top of the page so the header dissolves into the hero gradient,
           then a stronger 20px / 160%-saturation blur + ink-100 border +
           soft shadow once content scrolls under it. The `border-b` class
           only carves out the bottom border; the *color* is animated by
           the global stylesheet. */
			className="scroll-header sticky top-0 z-[var(--z-sticky)] hidden border-b md:block"
		>
			<div className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-4 sm:px-6 lg:px-8">
				<BrandLockup href={catalogHomeHref} siteName={siteName} logoUrl={brandLogoLight || brandLogoDark} tone="light" size="md" />

				<nav className="flex items-center gap-1">
					{NAV_LINKS.map((navLink) => {
						const href = navLink.matchBase === "/" ? catalogHomeHref : navLink.matchBase;
						const isActive = isNavActive(navLink.matchBase, pathname, catalogHomeHref);
						return <HeaderNavLink key={navLink.matchBase} href={href} label={navLink.label} isActive={isActive} />;
					})}
				</nav>

				<div className="ml-auto flex items-center gap-2">
					<button
						type="button"
						onClick={onOpenSearch}
						aria-label="Search products"
						className={classNames(
							"tap inline-flex h-10 items-center gap-1.5 rounded-full border border-transparent px-3.5 text-sm font-medium text-[var(--color-ink-800)] transition-colors hover:border-[var(--color-ink-200)] hover:text-[var(--color-ink-900)] focus-visible:border-[var(--color-ink-200)] focus-visible:text-[var(--color-ink-900)]",
							FOCUS_RING,
						)}
					>
						<Search size={15} aria-hidden />
						<span>Search</span>
					</button>
					{isActive ? (
						<HeaderAccountLink isActive={pathname.startsWith("/account")} />
					) : (
						<HeaderAccountLinkView href="/account" label="Account" isActive={pathname.startsWith("/account")} />
					)}
					<button
						type="button"
						onClick={() => {
							setHasOpenedCart(true);
							setIsCartOpen((previous) => !previous);
						}}
						onPointerEnter={() => void loadCartDropdown()}
						onFocus={() => void loadCartDropdown()}
						aria-label={cart.itemCount > 0 ? `Cart, ${cart.itemCount} ${cart.itemCount === 1 ? "item" : "items"}` : "Cart, empty"}
						aria-haspopup="dialog"
						aria-expanded={isCartOpen}
						className={classNames(
							"tap relative z-[2] inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
							FOCUS_RING,
							isCartOpen
								? "border-[var(--color-accent-500)] bg-[var(--color-accent-50)] text-[var(--color-accent-800)] shadow-[var(--shadow-sm)]"
								: "border-transparent text-[var(--color-ink-800)] hover:border-[var(--color-ink-200)] hover:text-[var(--color-ink-900)] focus-visible:border-[var(--color-ink-200)] focus-visible:text-[var(--color-ink-900)]",
						)}
					>
						<ShoppingBag size={15} aria-hidden />
						<span>Cart</span>
						{cart.itemCount > 0 && (
							<span
								key={cart.itemCount}
								aria-hidden
								className="animate-badge-pop ml-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--color-accent-500)] px-1 text-[11px] font-semibold text-[var(--color-ink-900)]"
							>
								{cart.itemCount}
							</span>
						)}
					</button>
				</div>
			</div>

			{hasOpenedCart ? <CartDropdown open={isCartOpen} onClose={() => setIsCartOpen(false)} /> : null}
		</header>
	);
}

interface HeaderNavLinkProps {
	href: string;
	label: string;
	isActive: boolean;
}

function HeaderNavLink({ href, label, isActive }: HeaderNavLinkProps) {
	const prefetchHandlers = usePrefetchOnIntent(isActive ? null : href);
	return (
		<Link
			href={href}
			aria-current={isActive ? "page" : undefined}
			onPointerDown={prefetchHandlers.onPointerDown}
			onTouchStart={prefetchHandlers.onTouchStart}
			onFocus={prefetchHandlers.onFocus}
			className={classNames(
				"tap rounded-[var(--radius-md)] px-3 py-2 text-sm transition-colors",
				FOCUS_RING,
				isActive ? "font-semibold text-[var(--color-accent-800)]" : "font-medium text-[var(--color-ink-600)] hover:text-[var(--color-ink-900)]",
			)}
		>
			{label}
		</Link>
	);
}

function HeaderAccountLink({ isActive }: { isActive: boolean }) {
	const signedIn = useIsSignedIn();
	// Until the check resolves (null), keep the neutral "Account" label that
	// matches the server render — only show "Sign in" once we know there's no
	// session, so there's no hydration mismatch.
	const showSignIn = signedIn === false;
	const href = showSignIn ? "/account/sign-in" : "/account";
	const label = showSignIn ? "Sign in" : "Account";
	const prefetchHandlers = usePrefetchOnIntent(href);
	return <HeaderAccountLinkView href={href} label={label} isActive={isActive} prefetchHandlers={prefetchHandlers} />;
}

/** Markup for the account link; the neutral `Account` state is what the server renders. */
function HeaderAccountLinkView({
	href,
	label,
	isActive,
	prefetchHandlers = {},
}: {
	href: string;
	label: string;
	isActive: boolean;
	prefetchHandlers?: ReturnType<typeof usePrefetchOnIntent>;
}) {
	return (
		<Link
			href={href}
			aria-label={label}
			onPointerDown={prefetchHandlers.onPointerDown}
			onTouchStart={prefetchHandlers.onTouchStart}
			onFocus={prefetchHandlers.onFocus}
			className={classNames(
				"tap inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
				FOCUS_RING,
				isActive
					? "border-[var(--color-ink-200)] bg-[var(--color-surface)] text-[var(--color-ink-900)] shadow-[var(--shadow-sm)]"
					: "border-transparent text-[var(--color-ink-800)] hover:border-[var(--color-ink-200)] hover:text-[var(--color-ink-900)] focus-visible:border-[var(--color-ink-200)] focus-visible:text-[var(--color-ink-900)]",
			)}
		>
			<User size={15} aria-hidden />
			<span>{label}</span>
		</Link>
	);
}
