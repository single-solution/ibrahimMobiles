"use client";

import { Plus, Trash2 } from "lucide-react";
import { buildTrackingUrl, COURIER_TRACKING_TOKEN, DEFAULT_COURIERS, MAX_COURIERS, slugify, type CourierOption } from "@store/shared";
import { Button } from "@store/ui";

import { TextField } from "@/components/forms/TextField";

interface CourierListEditorProps {
	/** Raw `couriersJson` store setting. */
	value: string;
	onChange(json: string): void;
	disabled?: boolean;
}

const SAMPLE_TRACKING_NUMBER = "1234567890";

function readRows(json: string): CourierOption[] {
	try {
		const parsed: unknown = JSON.parse(json || "[]");
		if (!Array.isArray(parsed)) {
			return [];
		}
		return parsed.map((row) => {
			const record = (row ?? {}) as Record<string, unknown>;
			return {
				name: typeof record.name === "string" ? record.name : "",
				slug: typeof record.slug === "string" ? record.slug : "",
				trackingUrlTemplate: typeof record.trackingUrlTemplate === "string" ? record.trackingUrlTemplate : "",
			};
		});
	} catch {
		return DEFAULT_COURIERS.map((courier) => ({ ...courier }));
	}
}

/** Seeded URLs are best guesses — flag them until the admin edits / confirms them. */
function isUnverifiedSeed(row: CourierOption): boolean {
	return DEFAULT_COURIERS.some((seed) => seed.slug === row.slug && seed.trackingUrlTemplate === row.trackingUrlTemplate);
}

/** Editable courier list (name, id, tracking URL template with `{{tracking}}`). Saved as JSON; the API normalises it. */
export function CourierListEditor({ value, onChange, disabled }: CourierListEditorProps) {
	const rows = readRows(value);

	function commit(next: CourierOption[]) {
		onChange(JSON.stringify(next));
	}

	function update(index: number, patch: Partial<CourierOption>) {
		commit(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
	}

	return (
		<div className="grid gap-3">
			{rows.length === 0 ? <p className="text-[12.5px] text-[var(--color-ink-500)]">No couriers — staff won&rsquo;t be able to pick one on orders.</p> : null}
			{rows.map((row, index) => {
				const preview = buildTrackingUrl(row.trackingUrlTemplate, SAMPLE_TRACKING_NUMBER);
				return (
					<div
						key={index}
						className="grid gap-2 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] p-3 md:grid-cols-[minmax(0,1fr)_140px_minmax(0,2fr)_auto] md:items-start"
					>
						<TextField
							id={`courier-name-${index}`}
							label="Courier"
							value={row.name}
							onChange={(event) => update(index, { name: event.target.value })}
							placeholder="e.g. TCS"
							maxLength={60}
							disabled={disabled}
						/>
						<TextField
							id={`courier-slug-${index}`}
							label="Id"
							value={row.slug}
							onChange={(event) => update(index, { slug: event.target.value })}
							placeholder={slugify(row.name, 40) || "auto"}
							maxLength={40}
							hint="Stored on orders — avoid changing"
							disabled={disabled}
						/>
						<TextField
							id={`courier-url-${index}`}
							label="Tracking URL template"
							value={row.trackingUrlTemplate}
							onChange={(event) => update(index, { trackingUrlTemplate: event.target.value })}
							placeholder={`https://courier.example/track?cn=${COURIER_TRACKING_TOKEN}`}
							maxLength={300}
							hint={
								isUnverifiedSeed(row)
									? "Verify: default link — open the preview to confirm it tracks a real parcel"
									: preview
										? `Preview: ${preview}`
										: `Must be https:// and contain ${COURIER_TRACKING_TOKEN}`
							}
							disabled={disabled}
						/>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="md:mt-6"
							leadingIcon={<Trash2 size={12} />}
							onClick={() => commit(rows.filter((_, rowIndex) => rowIndex !== index))}
							disabled={disabled}
							aria-label={`Remove ${row.name || "courier"}`}
						>
							Remove
						</Button>
					</div>
				);
			})}
			<div className="flex flex-wrap gap-2">
				<Button
					type="button"
					variant="outline"
					size="sm"
					leadingIcon={<Plus size={12} />}
					onClick={() => commit([...rows, { name: "", slug: "", trackingUrlTemplate: "" }])}
					disabled={disabled || rows.length >= MAX_COURIERS}
				>
					Add courier
				</Button>
			</div>
		</div>
	);
}
