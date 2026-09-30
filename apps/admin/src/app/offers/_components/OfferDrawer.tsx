"use client";

import { useDeferredValue, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@store/ui";
import {
	emptyStructuredContent,
	normalizeOfferConstraintsForScope,
	normalizeStructuredContent,
	validateCatalogOfferRules,
	type OfferAction,
	type OfferCondition,
	type OfferConstraints,
	type OfferSchedule,
	type SeoMeta,
	type StructuredContent,
} from "@store/shared";

import { CatalogSeoPanel } from "@/app/settings/_components/CatalogSeoPanel";
import { PreviewPanel } from "@/app/categories/_components/previewPanel";
import { OfferCardCompactPreview, OfferCardFullPreview } from "@/app/categories/_components/previews";
import { type GalleryImage, uploadGalleryImages } from "@/components/shared/uploads/imageStaging";
import { Drawer } from "@/components/ui/Drawer";
import { Stepper } from "@/components/ui/Stepper";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import { validateOfferActionValue } from "@/lib/api/offerActionValidation";
import { useUnsavedChangesGuard } from "@/lib/useUnsavedChangesGuard";
import type { AdminOffer } from "@/types/models";

import { OfferBasicsStep } from "./OfferBasicsStep";
import { OfferRulesEditor } from "./OfferRulesEditor";
import { DEFAULT_OFFER_COLOR, defaultCatalogConditions } from "./offersHelpers";

interface OfferDrawerProps {
	state: { mode: "new" } | { mode: "edit"; offer: AdminOffer; step?: number };
	allOffers: AdminOffer[];
	onClose: () => void;
	onSaved: () => void;
}

export function OfferDrawer({ state, allOffers, onClose, onSaved }: OfferDrawerProps) {
	const router = useRouter();
	const toast = useToast();
	const isEdit = state.mode === "edit";
	const initial = isEdit ? state.offer : null;

	const [title, setTitle] = useState(initial?.title ?? "");
	const [slug, setSlug] = useState(initial?.slug ?? "");
	const [discountLabel, setDiscountLabel] = useState(initial?.discountLabel ?? "");
	const [badgeLabel, setBadgeLabel] = useState(initial?.badgeLabel ?? "Limited");
	const [content, setContent] = useState<StructuredContent>(() => (initial ? normalizeStructuredContent(initial.content, initial.description) : emptyStructuredContent()));
	const description = content.summary;
	const [color, setColor] = useState<string>(initial?.color ?? DEFAULT_OFFER_COLOR);
	const [bannerImage, setBannerImage] = useState<GalleryImage | null>(initial?.bannerImage ?? null);
	const [bannerType, setBannerType] = useState<"image" | "color">(initial?.bannerImage ? "image" : "color");
	const [seo, setSeo] = useState<SeoMeta>(initial?.seo ?? {});
	const [offerId, setOfferId] = useState<string | null>(initial?.id ?? null);

	const [conditions, setConditions] = useState<OfferCondition[]>(() => {
		if (initial?.conditions?.length) {
			return initial.conditions;
		}
		return defaultCatalogConditions();
	});
	const [action, setAction] = useState<OfferAction>(initial?.action ?? { type: "percentage_discount", value: 10, target: "matched_items" });
	const [schedule, setSchedule] = useState<OfferSchedule>(initial?.schedule ?? {});
	const [constraints, setConstraints] = useState<OfferConstraints>(initial?.constraints ?? { allowLoyaltyPoints: false, isStackable: false, usageCount: 0 });

	const [isSaving, setIsSaving] = useState(false);
	const [step, setStep] = useState(() => {
		if (state.mode === "edit" && state.step) {
			return state.step;
		}
		return 1;
	});
	const isStandaloneEdit = isEdit && Boolean(state.step);
	const totalSteps = 3;
	const steps = [
		{ id: 1, label: "Basics" },
		{ id: 2, label: "Rules" },
		{ id: 3, label: "SEO & Publish" },
	];
	const drawerTitle = isStandaloneEdit ? (step === 1 ? "Edit banner" : step === 2 ? "Edit rules" : "Edit SEO") : isEdit ? "Edit offer" : "Create offer";

	// Unsaved-changes guard: fingerprint of every editable field, re-baselined
	// after each successful save (multi-step "Next" saves included).
	const snapshot = JSON.stringify({ title, slug, discountLabel, badgeLabel, content, color, bannerImage, bannerType, seo, conditions, action, schedule, constraints });
	const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
	const { confirmDiscard } = useUnsavedChangesGuard(snapshot !== savedSnapshot && !isSaving);

	function handleClose() {
		if (!confirmDiscard()) return;
		onClose();
	}

	const deferredContent = useDeferredValue(content);
	const previewOffer = useMemo(
		() => ({
			title,
			discountLabel,
			badgeLabel,
			color,
			expiresAt: schedule.endDate ? new Date(schedule.endDate).toISOString() : "",
			content: deferredContent,
		}),
		[title, discountLabel, badgeLabel, color, schedule.endDate, deferredContent],
	);

	async function handleSubmit(event: FormEvent<HTMLFormElement>, isNext = false) {
		event.preventDefault();
		const form = event.currentTarget;
		if (!form.reportValidity()) return;

		setIsSaving(true);
		try {
			if (step >= 2 || isStandaloneEdit) {
				const actionValueError = validateOfferActionValue(action);
				if (actionValueError) {
					toast.danger(actionValueError);
					return;
				}
				const catalogValidationError = validateCatalogOfferRules(conditions, action);
				if (catalogValidationError) {
					toast.danger(catalogValidationError);
					return;
				}
			}

			const [storedBannerImage] = bannerImage
				? await uploadGalleryImages([bannerImage], {
						subjectKind: "offers",
						subjectId: slug || title || initial?.id,
					})
				: [];

			const isFinalStep = !isNext;

			const payload = {
				title,
				slug: slug || undefined,
				discountLabel,
				badgeLabel,
				description,
				content,
				color,
				bannerImage: storedBannerImage ?? null,
				isActive: initial ? initial.isActive : isFinalStep ? true : false,
				seo,
				conditions,
				action,
				schedule,
				constraints: normalizeOfferConstraintsForScope(conditions, constraints),
			};
			const targetId = offerId;
			if (targetId) {
				await apiFetch(`/api/offers/${targetId}`, { method: "PUT", json: payload });
				if (isFinalStep) {
					toast.success("Offer updated");
				}
			} else {
				const created = await apiFetch<AdminOffer>(`/api/offers`, { method: "POST", json: payload });
				setOfferId(created.id);
				if (isFinalStep) {
					toast.success("Offer published");
				}
			}

			setSavedSnapshot(snapshot);
			if (isNext) {
				router.refresh();
				setStep((s) => Math.min(totalSteps, s + 1));
			} else {
				onSaved();
			}
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to save offer");
		} finally {
			setIsSaving(false);
		}
	}

	return (
		<Drawer
			isOpen
			onClose={handleClose}
			title={drawerTitle}
			width="xl"
			topBar={
				isStandaloneEdit ? undefined : (
					<div className="flex justify-center py-2">
						<Stepper steps={steps} currentStep={step} className="max-w-md" />
					</div>
				)
			}
			footer={
				isStandaloneEdit ? (
					<div className="flex items-center justify-end gap-2">
						<Button variant="ghost" size="md" type="button" onClick={handleClose}>
							Close
						</Button>
						<Button variant="primary" size="md" type="submit" form="offer-form" isLoading={isSaving}>
							Save
						</Button>
					</div>
				) : (
					<div className="flex items-center justify-between gap-2">
						<div className="text-sm font-medium text-[var(--color-ink-500)]">
							Step {step} of {totalSteps}
						</div>
						<div className="flex items-center gap-2">
							{step === 1 ? (
								<Button variant="ghost" size="md" type="button" onClick={handleClose}>
									Cancel
								</Button>
							) : (
								<Button variant="ghost" size="md" type="button" onClick={() => setStep((currentStep) => Math.max(1, currentStep - 1))}>
									Back
								</Button>
							)}
							{step < totalSteps ? (
								<Button variant="primary" size="md" type="submit" form="offer-form" isLoading={isSaving}>
									Next
								</Button>
							) : (
								<Button variant="primary" size="md" type="submit" form="offer-form" isLoading={isSaving}>
									{isEdit ? "Save changes" : "Publish offer"}
								</Button>
							)}
						</div>
					</div>
				)
			}
		>
			<div className={step === 3 ? "grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]" : ""}>
				<form
					id="offer-form"
					onSubmit={(event) => {
						handleSubmit(event, !isStandaloneEdit && step < totalSteps);
					}}
					className="space-y-4"
				>
					{step === 1 && (
						<OfferBasicsStep
							title={title}
							onTitleChange={setTitle}
							discountLabel={discountLabel}
							onDiscountLabelChange={setDiscountLabel}
							badgeLabel={badgeLabel}
							onBadgeLabelChange={setBadgeLabel}
							content={content}
							onContentChange={setContent}
							bannerType={bannerType}
							onBannerTypeChange={setBannerType}
							bannerImage={bannerImage}
							onBannerImageChange={setBannerImage}
							color={color}
							onColorChange={setColor}
						/>
					)}

					{step === 2 && (
						<div className="space-y-4">
							<h2 className="mb-4 text-lg font-bold text-[var(--color-ink-900)]">Offer Rules Engine</h2>
							<OfferRulesEditor
								conditions={conditions}
								onChangeConditions={setConditions}
								action={action}
								onChangeAction={setAction}
								schedule={schedule}
								onChangeSchedule={setSchedule}
								constraints={constraints}
								onChangeConstraints={setConstraints}
								peerOffers={allOffers}
								editingOfferId={offerId}
								onScopeConflict={(message) => toast.danger(message)}
							/>
						</div>
					)}

					{step === 3 && (
						<div className="space-y-4">
							<CatalogSeoPanel
								value={seo}
								onChange={setSeo}
								contextLabel={title ? `Offer · ${title}` : "Offer"}
								entity={{
									type: "offer",
									entity: {
										slug,
										title,
										description,
									},
								}}
							/>
						</div>
					)}
				</form>

				{step === 3 && (
					<PreviewPanel
						hint="Updates as you type. Mirrors offer cards on the deals page."
						tiles={[
							{
								surfaceLabel: "Appears on: Offer card (compact)",
								body: <OfferCardCompactPreview offer={previewOffer} />,
							},
							{
								surfaceLabel: "Appears on: Deals page (large card)",
								body: <OfferCardFullPreview offer={previewOffer} />,
							},
						]}
					/>
				)}
			</div>
		</Drawer>
	);
}
