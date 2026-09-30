"use client";

import { Button } from "@store/ui";

interface ProductWizardStep2FooterProps {
	standalone: boolean;
	stepLabel?: string;
	isManage: boolean;
	onBack?: () => void;
	nextLabel?: string;
	submitting: boolean;
	onSkip: () => void;
	onClose: () => void;
}

/** Sticky action bar for the variations step (skip / back / close / save). */
export function ProductWizardStep2Footer({ standalone, stepLabel, isManage, onBack, nextLabel, submitting, onSkip, onClose }: ProductWizardStep2FooterProps) {
	return (
		<div className="safe-bottom shrink-0 border-t border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-4 py-3 md:px-5 md:py-4">
			<div className={standalone ? "flex flex-wrap items-center justify-end gap-2" : "flex flex-wrap items-center justify-between gap-2"}>
				{!standalone && stepLabel ? <div className="text-sm font-medium text-[var(--color-ink-500)]">{stepLabel}</div> : null}
				<div className="flex flex-wrap items-center justify-end gap-2">
					{!isManage && !onBack && !standalone ? (
						<Button variant="ghost" size="sm" type="button" onClick={onSkip} disabled={submitting} className="mr-auto">
							Skip for now
						</Button>
					) : null}

					{onBack && !standalone ? (
						<Button variant="ghost" size="sm" type="button" onClick={onBack} disabled={submitting}>
							Back
						</Button>
					) : (
						<Button variant="ghost" size="sm" type="button" onClick={onClose} disabled={submitting}>
							{standalone || isManage ? "Close" : "Cancel"}
						</Button>
					)}

					<Button variant="primary" size="sm" type="submit" form="product-wizard-step2" isLoading={submitting}>
						{standalone ? "Save" : (nextLabel ?? (isManage ? "Save changes" : "Save variations"))}
					</Button>
				</div>
			</div>
		</div>
	);
}
