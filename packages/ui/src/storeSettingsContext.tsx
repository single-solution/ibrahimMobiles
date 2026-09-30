"use client";

import { createContext, useContext, type ReactNode } from "react";

import { CLIENT_STORE_SETTING_DEFAULTS, type ClientStoreSettings } from "@store/shared";

/**
 * React Context that delivers the client-safe store settings
 * (`ClientStoreSettings`, built with `toClientStoreSettings` in each app's
 * root layout) down to every client component. Server-only settings
 * (message templates, policy HTML, COD thresholds…) are not in it.
 * Shared by the storefront and admin apps — each app mounts its own provider,
 * so nothing is shared at runtime. The default value is the factory defaults
 * so an isolated render still works without explicit wiring.
 */
const StoreSettingsContext = createContext<ClientStoreSettings>(CLIENT_STORE_SETTING_DEFAULTS);

interface StoreSettingsProviderProps {
	value: ClientStoreSettings;
	children: ReactNode;
}

export function StoreSettingsProvider({ value, children }: StoreSettingsProviderProps) {
	return <StoreSettingsContext.Provider value={value}>{children}</StoreSettingsContext.Provider>;
}

export function useStoreSettings(): ClientStoreSettings {
	return useContext(StoreSettingsContext);
}
