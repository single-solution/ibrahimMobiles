"use client";

import { createContext, useContext, type ReactNode } from "react";

import { STORE_SETTING_DEFAULTS, type StoreSettings } from "@store/shared";

/**
 * React Context that delivers the runtime `StoreSettings` (resolved
 * server-side in each app's root layout) down to every client component.
 * Shared by the storefront and admin apps — each app mounts its own provider,
 * so nothing is shared at runtime. The default value is the factory defaults
 * so an isolated render still works without explicit wiring.
 */
const StoreSettingsContext = createContext<StoreSettings>(STORE_SETTING_DEFAULTS);

interface StoreSettingsProviderProps {
	value: StoreSettings;
	children: ReactNode;
}

export function StoreSettingsProvider({ value, children }: StoreSettingsProviderProps) {
	return <StoreSettingsContext.Provider value={value}>{children}</StoreSettingsContext.Provider>;
}

export function useStoreSettings(): StoreSettings {
	return useContext(StoreSettingsContext);
}
