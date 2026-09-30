/**
 * Server-side policy rendering: settings HTML → sanitized, template-filled
 * HTML for `/policies/{slug}`. Reads only tag-cached settings (`settings`
 * tag), so the static policy pages revalidate when an admin saves.
 */

import { cache } from "react";

import {
	buildPolicyTemplateVariables,
	CHAT_ASSISTANT_PROVIDER_LABELS,
	formatCurrencyAmount,
	hasPolicyContent,
	isAssistantProviderConfigured,
	marketingTagNames,
	normalizeChatAssistantProvider,
	POLICY_DOCUMENTS,
	renderPolicyTemplate,
	resolveMarketingTagIds,
	sanitizePolicyHtmlServer,
	type PolicyDocument,
	type PolicySlug,
} from "@store/shared";

import { getChatSettings } from "@/lib/chat/chatSettings";
import { getStoreSettingsCached } from "@/lib/core/cached";

export interface RenderedPolicy {
	doc: PolicyDocument;
	/** Sanitized, template-filled HTML ("" when the admin left it empty). */
	html: string;
}

const loadPolicyVariables = cache(async () => {
	const [settings, chat] = await Promise.all([getStoreSettingsCached(), getChatSettings()]);
	const provider = normalizeChatAssistantProvider(chat.assistantProvider);
	const apiKey = provider === "google" ? chat.providerApiKeyGoogle : provider === "anthropic" ? chat.providerApiKeyAnthropic : chat.providerApiKeyOpenai;
	const assistantOn = chat.enabled && chat.assistantEnabled && isAssistantProviderConfigured(provider, apiKey);
	return {
		settings,
		variables: buildPolicyTemplateVariables({
			siteName: settings.siteName,
			legalBusinessName: settings.legalBusinessName,
			moneybackDays: settings.moneybackDays,
			defaultWarrantyMonths: settings.defaultWarrantyMonths,
			globalDeliveryNote: settings.globalDeliveryNote,
			courierFlatFee: formatCurrencyAmount(settings.courierFlatFeeRupees),
			freeDeliveryThreshold: formatCurrencyAmount(settings.freeDeliveryThresholdRupees),
			supportPhone: settings.supportPhone,
			supportEmail: settings.supportEmail,
			whatsappNumber: settings.whatsappNumber,
			enabledMarketingTags: marketingTagNames(resolveMarketingTagIds(settings)),
			aiChatProvider: assistantOn ? CHAT_ASSISTANT_PROVIDER_LABELS[provider] : null,
		}),
	};
});

export async function renderPolicy(slug: PolicySlug): Promise<RenderedPolicy | null> {
	const doc = POLICY_DOCUMENTS.find((candidate) => candidate.slug === slug);
	if (!doc) return null;
	const { settings, variables } = await loadPolicyVariables();
	const raw = settings[doc.field] ?? "";
	// Sanitize again at render: values saved before server sanitization existed stay safe.
	const html = hasPolicyContent(raw) ? sanitizePolicyHtmlServer(renderPolicyTemplate(raw, variables)) : "";
	return { doc, html };
}

/** Policies with visible content — footer links + static sitemap. */
export async function listPublishedPolicies(): Promise<PolicyDocument[]> {
	const settings = await getStoreSettingsCached();
	return POLICY_DOCUMENTS.filter((doc) => hasPolicyContent(settings[doc.field]));
}
