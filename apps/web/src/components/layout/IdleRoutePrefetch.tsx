"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";

import { useShopHref } from "@/lib/core/storefrontReferenceContext";
import { idlePrefetchAllowed } from "@store/shared";

/**
 * Static (ISR, CDN-served) routes worth warming after first paint. Capped at
 * two: every prefetch is a request, and dynamic routes would each cost a
 * function invocation — so only prerendered pages belong here.
 */
const MAX_IDLE_PREFETCH_ROUTES = 2;

/** Warm the router cache for the top static routes, on fast connections only. */
export function IdleRoutePrefetch() {
	const router = useRouter();
	const catalogHomeHref = useShopHref();

	const routes = useMemo(() => [...new Set([catalogHomeHref, "/deals"])].slice(0, MAX_IDLE_PREFETCH_ROUTES), [catalogHomeHref]);

	useEffect(() => {
		if (!idlePrefetchAllowed()) {
			return;
		}

		const run = () => {
			for (const route of routes) {
				try {
					router.prefetch(route);
				} catch {
					// ignore — bad URL or duplicate prefetch.
				}
			}
		};

		const supportsIdle = typeof window.requestIdleCallback === "function";
		if (supportsIdle) {
			const handle = window.requestIdleCallback(run, { timeout: 3000 });
			return () => window.cancelIdleCallback(handle);
		}

		const handle = window.setTimeout(run, 1500);
		return () => window.clearTimeout(handle);
	}, [router, routes]);

	return null;
}
