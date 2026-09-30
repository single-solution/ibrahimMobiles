import type { ReactNode } from "react";

interface RouteTransitionProps {
	children: ReactNode;
}

/**
 * Route content wrapper shared by the storefront and admin shells.
 *
 * Navigations commit skeleton-first like a fresh load: the new route's
 * Suspense fallbacks paint immediately, then the streamed content replaces
 * them (the storefront adds per-section `.reveal` motion on top). We
 * deliberately do NOT run a page-wide cross-fade / View Transition here —
 * holding the previous page inside `startViewTransition()` lifted the
 * captured `<main>` into the browser top layer (painting over fixed chrome
 * such as the bottom tab bar) and produced a content-then-skeleton flash on
 * prefetched routes.
 *
 * `flex min-h-0 flex-1 flex-col` passes the shell's flex stretch through to
 * the page root (e.g. `.storefront-page-center` fills the space between
 * header and footer). No hooks — renders on the server.
 */
export function RouteTransition({ children }: RouteTransitionProps) {
	return <div className="flex min-h-0 flex-1 flex-col">{children}</div>;
}
