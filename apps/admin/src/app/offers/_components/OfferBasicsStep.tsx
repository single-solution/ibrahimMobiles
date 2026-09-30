"use client";

import { classNames, type StructuredContent } from "@store/shared";

import { SelectionToggleCards } from "@/components/forms/SelectionToggleCards";
import { StructuredContentEditor } from "@/components/forms/StructuredContentEditor";
import { TextField } from "@/components/forms/TextField";
import { ImageUpload } from "@/components/shared/uploads/ImageUpload";
import type { GalleryImage } from "@/components/shared/uploads/imageStaging";
import { OFFER_FIELD_LIMITS } from "@/lib/api/fieldLimits";

import { ACCENT_OPTIONS } from "./offersHelpers";

interface OfferBasicsStepProps {
	title: string;
	onTitleChange: (value: string) => void;
	discountLabel: string;
	onDiscountLabelChange: (value: string) => void;
	badgeLabel: string;
	onBadgeLabelChange: (value: string) => void;
	content: StructuredContent;
	onContentChange: (value: StructuredContent) => void;
	bannerType: "image" | "color";
	onBannerTypeChange: (value: "image" | "color") => void;
	bannerImage: GalleryImage | null;
	onBannerImageChange: (value: GalleryImage | null) => void;
	color: string;
	onColorChange: (value: string) => void;
}

/** Step 1 of the offer drawer: copy, description and banner style. */
export function OfferBasicsStep({
	title,
	onTitleChange,
	discountLabel,
	onDiscountLabelChange,
	badgeLabel,
	onBadgeLabelChange,
	content,
	onContentChange,
	bannerType,
	onBannerTypeChange,
	bannerImage,
	onBannerImageChange,
	color,
	onColorChange,
}: OfferBasicsStepProps) {
	return (
		<div className="space-y-4">
			<TextField label="Title" value={title} onChange={(event) => onTitleChange(event.target.value)} required maxLength={OFFER_FIELD_LIMITS.title} placeholder="Eid Bundle" />
			<div className="grid gap-3 sm:grid-cols-2">
				<TextField
					label="Discount label"
					value={discountLabel}
					onChange={(event) => onDiscountLabelChange(event.target.value)}
					required
					maxLength={OFFER_FIELD_LIMITS.discountLabel}
					placeholder="Up to 22% off"
				/>
				<TextField
					label="Badge label"
					value={badgeLabel}
					onChange={(event) => onBadgeLabelChange(event.target.value)}
					required
					maxLength={OFFER_FIELD_LIMITS.badgeLabel}
					placeholder="Limited"
				/>
			</div>
			<div className="grid gap-4 lg:grid-cols-2">
				<StructuredContentEditor
					value={content}
					onChange={onContentChange}
					summaryLabel="Description"
					summaryPlaceholder="Buy any item from this category and get…"
					summaryRows={4}
					maxSummaryLength={OFFER_FIELD_LIMITS.description}
					bulletsHint="Optional bullets surfaced on the deals page below the offer headline."
				/>
				<div className="space-y-4">
					<SelectionToggleCards
						label="Banner style"
						value={bannerType}
						onChange={(nextType) => {
							onBannerTypeChange(nextType);
							if (nextType === "color") {
								onBannerImageChange(null);
							}
						}}
						options={[
							{
								value: "image",
								title: "Banner image",
								description: "Upload a wide image for deals and homepage cards.",
							},
							{
								value: "color",
								title: "Solid color",
								description: "Use an accent color as the card background.",
							},
						]}
					/>

					{bannerType === "image" ? (
						<ImageUpload
							label="Offer banner"
							value={bannerImage}
							onChange={onBannerImageChange}
							aspect="wide"
							hint="Used on the deals page and homepage feature cards when present."
						/>
					) : (
						<div>
							<label className="mb-2 block text-[13px] font-medium text-[var(--color-ink-900)]">Accent Color</label>
							<div className="flex flex-wrap gap-2">
								{ACCENT_OPTIONS.map((opt) => (
									<button
										key={opt.value}
										type="button"
										onClick={() => onColorChange(opt.value)}
										className={classNames(
											"h-8 w-8 rounded-full border-2 transition-all",
											color === opt.value ? "border-[var(--color-ink-900)] scale-110 shadow-sm" : "border-transparent hover:border-[var(--color-ink-300)] hover:scale-105",
										)}
										style={{ backgroundColor: opt.value }}
										title={opt.label}
									/>
								))}
							</div>
							<p className="mt-2 text-[13px] text-[var(--color-ink-500)]">Used as the background for the offer card if no banner image is provided.</p>
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
