"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { apiFetch } from "@/lib/api";
import { useVisibleInterval } from "@/lib/useVisibleInterval";

export interface SidebarSummary {
	ordersUnread: number;
	customersUnread: number;
	inquiriesUnread: number;
}

const POLL_INTERVAL_MS = 30_000;

const SidebarSummaryContext = createContext<SidebarSummary | null>(null);

export function refreshSidebarSummary(): void {
	if (typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("refresh-sidebar-summary"));
	}
}

export function SidebarSummaryProvider({ children }: { children: ReactNode }) {
	const [summary, setSummary] = useState<SidebarSummary | null>(null);
	const mountedRef = useRef(true);

	const load = useCallback(async () => {
		try {
			const data = await apiFetch<SidebarSummary>("/api/sidebar/summary");
			if (mountedRef.current) {
				setSummary(data);
			}
		} catch {
			// ignore — badges stay hidden until the next poll
		}
	}, []);

	useEffect(() => {
		mountedRef.current = true;
		const handleRefresh = () => void load();
		window.addEventListener("refresh-sidebar-summary", handleRefresh);
		return () => {
			mountedRef.current = false;
			window.removeEventListener("refresh-sidebar-summary", handleRefresh);
		};
	}, [load]);

	// Initial fetch + poll; paused while the tab is hidden, catches up on return.
	useVisibleInterval(() => void load(), POLL_INTERVAL_MS, { immediate: true });

	return <SidebarSummaryContext.Provider value={summary}>{children}</SidebarSummaryContext.Provider>;
}

export function useSidebarSummary(): SidebarSummary | null {
	return useContext(SidebarSummaryContext);
}

/**
 * Mark a list section as seen when its page mounts (advances this admin's
 * watermark, then refreshes the badges). Best-effort — failures only leave
 * the badge showing until the next visit.
 */
export function useMarkSidebarSectionSeen(section: "orders" | "customers"): void {
	useEffect(() => {
		let cancelled = false;
		apiFetch("/api/sidebar/seen", { method: "POST", json: { section } })
			.then(() => {
				if (!cancelled) {
					refreshSidebarSummary();
				}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [section]);
}
