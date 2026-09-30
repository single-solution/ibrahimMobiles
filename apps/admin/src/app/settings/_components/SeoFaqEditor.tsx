"use client";

import { Plus, Trash2 } from "lucide-react";

import { Button } from "@store/ui";
import { SEO_META_FIELD_LIMITS, type SeoFaqEntry } from "@store/shared";

import { FormSection } from "@/components/forms/FormSection";
import { TextArea } from "@/components/forms/TextArea";
import { TextField } from "@/components/forms/TextField";

interface SeoFaqEditorProps {
	value: SeoFaqEntry[] | undefined;
	onChange: (next: SeoFaqEntry[]) => void;
	/** e.g. "Mobiles" — used in the hint copy. */
	subject: string;
	disabled?: boolean;
}

/**
 * Admin-authored FAQs. Rendered visibly on the storefront page AND marked up
 * as FAQPage JSON-LD — so answers must be true and match what staff would
 * tell a customer.
 */
export function SeoFaqEditor({ value, onChange, subject, disabled }: SeoFaqEditorProps) {
	const rows = value ?? [];
	const update = (index: number, patch: Partial<SeoFaqEntry>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
	return (
		<FormSection
			title="FAQs (shown on the page)"
			description={`Real questions customers ask about ${subject || "this category"} — PTA status, grades, warranty, delivery, payment. Shown under the listing and marked up for search engines. Up to ${SEO_META_FIELD_LIMITS.maxFaqs}.`}
		>
			<div className="space-y-4">
				{rows.map((row, index) => (
					<div key={index} className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] p-3">
						<TextField
							label={`Question ${index + 1}`}
							value={row.question}
							maxLength={SEO_META_FIELD_LIMITS.faqQuestion}
							onChange={(event) => update(index, { question: event.target.value })}
							placeholder="Are these phones PTA approved?"
							disabled={disabled}
						/>
						<TextArea
							label="Answer"
							value={row.answer}
							maxLength={SEO_META_FIELD_LIMITS.faqAnswer}
							rows={3}
							onChange={(event) => update(index, { answer: event.target.value })}
							disabled={disabled}
						/>
						<Button type="button" variant="ghost" size="sm" leadingIcon={<Trash2 size={14} />} onClick={() => onChange(rows.filter((_, i) => i !== index))} disabled={disabled}>
							Remove
						</Button>
					</div>
				))}
				{rows.length < SEO_META_FIELD_LIMITS.maxFaqs ? (
					<Button
						type="button"
						variant="secondary"
						size="sm"
						leadingIcon={<Plus size={14} />}
						onClick={() => onChange([...rows, { question: "", answer: "" }])}
						disabled={disabled}
					>
						Add FAQ
					</Button>
				) : null}
			</div>
		</FormSection>
	);
}
