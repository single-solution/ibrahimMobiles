/**
 * Storefront-facing loader for `chat.*` settings. Derived from the shared
 * cached settings entry in `cached.ts` (1h, `settings` tag).
 */

import { mergeChatSettingsFromDb, type ChatSettingsValues } from "@store/shared";

import { getStorefrontSettingDocsCached } from "@/lib/core/cached";

export type ChatSettings = ChatSettingsValues;

export async function getChatSettings(): Promise<ChatSettings> {
	try {
		const docs = await getStorefrontSettingDocsCached();
		return mergeChatSettingsFromDb(docs);
	} catch {
		// An Atlas hiccup must not crash the root layout (which renders the
		// chat widget on every page) — fall back to built-in defaults.
		return mergeChatSettingsFromDb([]);
	}
}
