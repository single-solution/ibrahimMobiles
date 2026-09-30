"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** Fired when a client navigation commits — RevealRoot re-scans for entrances. */
export const ROUTE_REVEAL_EVENT = "storefront:route-reveal";

export function dispatchRouteReveal(): void {
	if (typeof window === "undefined") {
		return;
	}
	window.dispatchEvent(new Event(ROUTE_REVEAL_EVENT));
}

/**
 * Single, app-wide IntersectionObserver that flips any `.reveal` element
 * into the visible state once it scrolls into view.
 */
const REVEAL_CANDIDATE = ".reveal:not([data-reveal='visible']), .reveal-fade:not([data-reveal='visible'])";
const REVEAL_WATCHDOG_MS = 4000;
/** Added to <html> once the driver runs; globals.css only hides `.reveal`
 *  elements under it, so no-JS / pre-hydration renders stay visible. */
const REVEAL_ARMED_CLASS = "js-reveal";

function isScrollRevealTarget(element: Element): boolean {
	return element.classList.contains("reveal-scroll") || Boolean(element.closest(".reveal-scroll-list"));
}

function RevealRootSearchSync({ onSearchKey }: { onSearchKey: (key: string) => void }) {
	const searchParams = useSearchParams();

	useEffect(() => {
		onSearchKey(searchParams?.toString() ?? "");
	}, [searchParams, onSearchKey]);

	return null;
}

function RevealRootDriver({ routeKey }: { routeKey: string }) {
	useEffect(() => {
		if (typeof window === "undefined") {
			return;
		}

		const reveal = (target: Element, viaScroll = false) => {
			if (viaScroll || isScrollRevealTarget(target)) {
				(target as HTMLElement).style.setProperty("--reveal-delay", "0ms");
			}
			target.setAttribute("data-reveal", "visible");
		};

		const isInViewport = (element: HTMLElement): boolean => {
			const rect = element.getBoundingClientRect();
			const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
			const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
			return rect.top < viewportHeight * 0.92 && rect.bottom > viewportHeight * 0.04 && rect.left < viewportWidth && rect.right > 0;
		};

		const supportsIO = "IntersectionObserver" in window;

		let observer: IntersectionObserver | null = null;
		let mutation: MutationObserver | null = null;

		const observeAll = () => {
			if (!supportsIO || !observer) {
				document.querySelectorAll<HTMLElement>(REVEAL_CANDIDATE).forEach((element) => {
					reveal(element, isScrollRevealTarget(element));
				});
				return;
			}
			document.querySelectorAll<HTMLElement>(REVEAL_CANDIDATE).forEach((element) => {
				observer?.observe(element);
			});
		};

		const visitAddedNode = (node: HTMLElement) => {
			if (!supportsIO || !observer) {
				if (node.matches?.(REVEAL_CANDIDATE)) {
					reveal(node, isScrollRevealTarget(node));
				}
				node.querySelectorAll<HTMLElement>(REVEAL_CANDIDATE).forEach((element) => {
					reveal(element, isScrollRevealTarget(element));
				});
				return;
			}

			if (node.matches?.(REVEAL_CANDIDATE)) {
				observer.observe(node);
			}
			if (node.querySelector?.(".reveal, .reveal-fade")) {
				node.querySelectorAll<HTMLElement>(REVEAL_CANDIDATE).forEach((element) => {
					observer?.observe(element);
				});
			}
		};

		/** Soft-nav / RSC streams insert HTML before React hydrates. Mutating
		 *  `data-reveal` in that window causes hydration mismatches — defer. */
		const scheduleVisitAddedNode = (node: HTMLElement) => {
			window.setTimeout(() => {
				if (!node.isConnected) {
					return;
				}
				visitAddedNode(node);
			}, 0);
		};

		const bootstrap = () => {
			// Content is visible by default (SSR paints it, no JS gate on
			// FCP/LCP). Before arming the hidden state, promote everything
			// already on screen so above-the-fold blocks never blink out;
			// only below-the-fold `.reveal` elements get the entrance.
			const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
			document.querySelectorAll<HTMLElement>(REVEAL_CANDIDATE).forEach((element) => {
				const rect = element.getBoundingClientRect();
				if (rect.top < viewportHeight && rect.bottom > 0) {
					reveal(element, true);
				}
			});
			document.documentElement.classList.add(REVEAL_ARMED_CLASS);

			if (supportsIO) {
				observer = new IntersectionObserver(
					(entries) => {
						for (const entry of entries) {
							if (entry.isIntersecting) {
								reveal(entry.target, true);
								observer?.unobserve(entry.target);
							}
						}
					},
					{
						rootMargin: "0px 0px -5% 0px",
						threshold: 0.06,
					},
				);
			}

			observeAll();

			mutation = new MutationObserver((records) => {
				for (const record of records) {
					record.addedNodes.forEach((node) => {
						if (node instanceof HTMLElement) {
							scheduleVisitAddedNode(node);
						}
					});
				}
			});

			const mutationRoot = document.querySelector("main") ?? document.body;
			mutation.observe(mutationRoot, { childList: true, subtree: true });
		};

		const frame = window.requestAnimationFrame(bootstrap);

		const onRouteReveal = () => {
			window.setTimeout(() => {
				window.requestAnimationFrame(observeAll);
			}, 0);
		};
		window.addEventListener(ROUTE_REVEAL_EVENT, onRouteReveal);

		const watchdog = window.setTimeout(() => {
			document.querySelectorAll<HTMLElement>(REVEAL_CANDIDATE).forEach((element) => {
				reveal(element, isScrollRevealTarget(element));
			});
		}, REVEAL_WATCHDOG_MS);

		return () => {
			window.cancelAnimationFrame(frame);
			window.clearTimeout(watchdog);
			window.removeEventListener(ROUTE_REVEAL_EVENT, onRouteReveal);
			observer?.disconnect();
			mutation?.disconnect();
		};
	}, [routeKey]);

	return null;
}

export function RevealRoot() {
	const pathname = usePathname();
	const [searchKey, setSearchKey] = useState("");
	const onSearchKey = useCallback((key: string) => {
		setSearchKey(key);
	}, []);
	const routeKey = `${pathname}?${searchKey}`;

	return (
		<>
			<RevealRootDriver routeKey={routeKey} />
			<Suspense fallback={null}>
				<RevealRootSearchSync onSearchKey={onSearchKey} />
			</Suspense>
		</>
	);
}
