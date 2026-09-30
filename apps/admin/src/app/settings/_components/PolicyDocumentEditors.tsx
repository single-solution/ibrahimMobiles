"use client";

import { useState } from "react";
import { ExternalLink, FileText, Package, RotateCcw, Scale, Shield, ShieldCheck } from "lucide-react";
import { Button } from "@store/ui";
import { hasPolicyContent, POLICY_DOCUMENTS, POLICY_TEMPLATE_TOKENS, policyPath, resolvePublicSiteUrl, type PolicyHtmlField, type StoreSettings } from "@store/shared";
import { Modal } from "@/components/ui/Modal";
import { RichHtmlEditor } from "@/components/forms/RichHtmlEditor";

interface PolicyDocumentEditorProps {
	draft: StoreSettings;
	setField<K extends keyof StoreSettings>(field: K, value: StoreSettings[K]): void;
	canUpdate: boolean;
}

const POLICY_ICONS: Record<PolicyHtmlField, typeof FileText> = {
	privacyPolicyHtml: Shield,
	termsPolicyHtml: Scale,
	returnPolicyHtml: RotateCcw,
	warrantyPolicyHtml: ShieldCheck,
	shippingPolicyHtml: Package,
};

export function PolicyDocumentEditors({ draft, setField, canUpdate }: PolicyDocumentEditorProps) {
	const [openField, setOpenField] = useState<PolicyHtmlField | null>(null);
	const openDoc = POLICY_DOCUMENTS.find((doc) => doc.field === openField) ?? null;
	const siteUrl = resolvePublicSiteUrl(draft.publicSiteUrl);

	return (
		<>
			<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
				{POLICY_DOCUMENTS.map((doc) => {
					const Icon = POLICY_ICONS[doc.field];
					const hasContent = hasPolicyContent(draft[doc.field]);
					return (
						<div key={doc.field} className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-canvas)] p-4">
							<div className="flex items-start gap-3">
								<span className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-md)] bg-[var(--color-accent-50)] text-[var(--color-accent-700)]">
									<Icon size={16} />
								</span>
								<div className="min-w-0">
									<p className="text-[13px] font-semibold text-[var(--color-ink-900)]">{doc.title}</p>
									<p className="mt-0.5 text-[12px] text-[var(--color-ink-500)]">
										{hasContent ? `Published at ${policyPath(doc.slug)} and linked from the footer.` : "Empty — the page returns 404 and is hidden from the footer and sitemap."}
									</p>
								</div>
							</div>
							<div className="mt-auto flex flex-wrap gap-2">
								<Button type="button" variant="secondary" size="sm" onClick={() => setOpenField(doc.field)} disabled={!canUpdate}>
									Edit
								</Button>
								{hasContent ? (
									<a
										href={`${siteUrl}${policyPath(doc.slug)}`}
										target="_blank"
										rel="noopener noreferrer"
										className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-accent-700)] hover:underline"
									>
										View <ExternalLink size={12} aria-hidden />
									</a>
								) : null}
							</div>
						</div>
					);
				})}
			</div>

			{openDoc ? (
				<Modal
					isOpen
					onClose={() => setOpenField(null)}
					title={openDoc.title}
					maxWidth="3xl"
					footer={
						<div className="flex justify-end">
							<Button type="button" variant="primary" size="sm" onClick={() => setOpenField(null)}>
								Done
							</Button>
						</div>
					}
				>
					<p className="mb-2 text-[12.5px] text-[var(--color-ink-500)]">
						Shown at {policyPath(openDoc.slug)}. Save the Policies tab when you are finished — HTML is sanitized on save.
					</p>
					<details className="mb-3 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-3 py-2 text-[12px] text-[var(--color-ink-600)]">
						<summary className="cursor-pointer font-semibold text-[var(--color-ink-800)]">Auto-filled placeholders</summary>
						<p className="mt-1.5">Type these anywhere in the text; the storefront fills them from your live settings.</p>
						<ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
							{Object.entries(POLICY_TEMPLATE_TOKENS).map(([token, label]) => (
								<li key={token}>
									<code className="rounded bg-[var(--color-ink-50)] px-1 font-mono text-[11.5px]">{`{{${token}}}`}</code> — {label}
								</li>
							))}
						</ul>
					</details>
					<RichHtmlEditor value={draft[openDoc.field]} onChange={(html) => setField(openDoc.field, html)} disabled={!canUpdate} placeholder="Write your policy here…" />
				</Modal>
			) : null}
		</>
	);
}
