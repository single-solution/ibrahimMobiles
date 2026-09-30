"use client";

import { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, RotateCcw, ShieldCheck, X } from "lucide-react";
import {
	classNames,
	formatStorefrontDate,
	isReturnPhotoContentType,
	RETURN_PHOTO_CONTENT_TYPES,
	RETURN_PHOTO_MAX_BYTES,
	RETURN_REQUEST_DETAILS_MAX_LENGTH,
	RETURN_REQUEST_MAX_PHOTOS,
	RETURN_REQUEST_REASON_LABELS,
	RETURN_REQUEST_REASONS,
	RETURN_REQUEST_STATUS_DESCRIPTIONS,
	RETURN_REQUEST_STATUS_LABELS,
	RETURN_REQUEST_TYPE_LABELS,
	RETURN_REQUEST_TYPES,
	type ReturnRequestReason,
	type ReturnRequestStatus,
	type ReturnRequestType,
} from "@store/shared";
import { Button } from "@store/ui";
import { Card } from "@/components/ui/Card";

import type { OrderReturnsView } from "@/lib/returns/accountReturns";

const STATUS_TONE: Record<ReturnRequestStatus, string> = {
	requested: "bg-[var(--color-warn-50)] text-[var(--color-warn-800)]",
	approved: "bg-[var(--color-info-50)] text-[var(--color-info-800)]",
	received: "bg-[var(--color-info-50)] text-[var(--color-info-800)]",
	rejected: "bg-[var(--color-danger-50)] text-[var(--color-danger-800)]",
	refunded: "bg-[var(--color-success-50)] text-[var(--color-success-800)]",
	replaced: "bg-[var(--color-success-50)] text-[var(--color-success-800)]",
	repaired: "bg-[var(--color-success-50)] text-[var(--color-success-800)]",
	closed: "bg-[var(--color-canvas-deep)] text-[var(--color-ink-700)]",
};

interface ReturnRequestsSectionProps {
	orderNumber: string;
	view: OrderReturnsView;
}

/** Customer's return / warranty claims for one order, plus the form to raise a new one. */
export function ReturnRequestsSection({ orderNumber, view }: ReturnRequestsSectionProps) {
	const [isFormOpen, setIsFormOpen] = useState(false);

	if (view.requests.length === 0 && !view.canRequest) {
		return null;
	}

	return (
		<Card className="overflow-hidden">
			<div className="flex items-center justify-between gap-2 border-b border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)]/60 px-4 py-3 md:px-5">
				<p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">Returns &amp; warranty</p>
				{view.canRequest && !isFormOpen ? (
					<Button type="button" variant="outline" size="sm" leadingIcon={<RotateCcw size={13} />} onClick={() => setIsFormOpen(true)}>
						Request return / warranty
					</Button>
				) : null}
			</div>

			{view.requests.length > 0 ? (
				<ul className="divide-y divide-[var(--color-ink-100)]">
					{view.requests.map((request) => (
						<li key={request.id} className="space-y-1.5 p-4 md:p-5">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<p className="text-[13.5px] font-semibold text-[var(--color-ink-900)]">
									{RETURN_REQUEST_TYPE_LABELS[request.type]} · <span className="font-mono text-[12.5px]">{request.reference}</span>
								</p>
								<span className={classNames("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUS_TONE[request.status])}>
									{RETURN_REQUEST_STATUS_LABELS[request.status]}
								</span>
							</div>
							<p className="text-[12.5px] text-[var(--color-ink-600)]">{RETURN_REQUEST_STATUS_DESCRIPTIONS[request.status]}</p>
							<p className="text-[12px] text-[var(--color-ink-500)]">
								{request.items.map((item) => `${item.productName} × ${item.quantity}`).join(", ")} · {RETURN_REQUEST_REASON_LABELS[request.reason]} · Raised{" "}
								{formatStorefrontDate(request.createdAt)}
							</p>
						</li>
					))}
				</ul>
			) : null}

			{isFormOpen ? <ReturnRequestForm orderNumber={orderNumber} view={view} onCancel={() => setIsFormOpen(false)} /> : null}
		</Card>
	);
}

interface ReturnRequestFormProps {
	orderNumber: string;
	view: OrderReturnsView;
	onCancel: () => void;
}

interface UploadedPhoto {
	url: string;
	name: string;
}

function ReturnRequestForm({ orderNumber, view, onCancel }: ReturnRequestFormProps) {
	const router = useRouter();
	const availableTypes = useMemo(() => RETURN_REQUEST_TYPES.filter((type) => view.items.some((item) => item.claimableQuantity > 0 && item.windows[type].eligible)), [view.items]);
	const [type, setType] = useState<ReturnRequestType>(availableTypes[0] ?? "warranty");
	const [quantities, setQuantities] = useState<Record<string, number>>({});
	const [reason, setReason] = useState<ReturnRequestReason>("defective");
	const [details, setDetails] = useState("");
	const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
	const [isUploading, setIsUploading] = useState(false);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	const eligibleItems = view.items.filter((item) => item.claimableQuantity > 0 && item.windows[type].eligible);
	const selectedItems = eligibleItems.filter((item) => (quantities[item.orderItemId] ?? 0) > 0);

	async function uploadPhoto(file: File): Promise<UploadedPhoto> {
		if (!isReturnPhotoContentType(file.type)) {
			throw new Error("Photos must be JPG, PNG or WebP.");
		}
		if (file.size > RETURN_PHOTO_MAX_BYTES) {
			throw new Error(`Each photo must be under ${Math.round(RETURN_PHOTO_MAX_BYTES / (1024 * 1024))} MB.`);
		}
		const ticketResponse = await fetch("/api/account/return-photos", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ contentType: file.type, sizeBytes: file.size }),
		});
		const ticket = (await ticketResponse.json().catch(() => null)) as { uploadUrl?: string; publicUrl?: string; headers?: Record<string, string>; error?: string } | null;
		if (!ticketResponse.ok || !ticket?.uploadUrl || !ticket.publicUrl) {
			throw new Error(ticket?.error ?? "Could not start the upload.");
		}
		const put = await fetch(ticket.uploadUrl, { method: "PUT", headers: ticket.headers ?? { "Content-Type": file.type }, body: file });
		if (!put.ok) {
			throw new Error("Photo upload failed. Please try again.");
		}
		return { url: ticket.publicUrl, name: file.name };
	}

	async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
		const files = Array.from(event.target.files ?? []).slice(0, RETURN_REQUEST_MAX_PHOTOS - photos.length);
		event.target.value = "";
		if (files.length === 0) {
			return;
		}
		setIsUploading(true);
		setErrorMessage(null);
		try {
			const uploaded: UploadedPhoto[] = [];
			for (const file of files) {
				uploaded.push(await uploadPhoto(file));
			}
			setPhotos((previous) => [...previous, ...uploaded].slice(0, RETURN_REQUEST_MAX_PHOTOS));
		} catch (error) {
			setErrorMessage(error instanceof Error ? error.message : "Photo upload failed.");
		} finally {
			setIsUploading(false);
		}
	}

	async function handleSubmit(event: FormEvent) {
		event.preventDefault();
		if (isSubmitting || isUploading) {
			return;
		}
		if (selectedItems.length === 0) {
			setErrorMessage("Choose at least one item.");
			return;
		}
		setIsSubmitting(true);
		setErrorMessage(null);
		try {
			const response = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/return-requests`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					type,
					reason,
					details: details.trim() || undefined,
					items: selectedItems.map((item) => ({ orderItemId: item.orderItemId, quantity: quantities[item.orderItemId] })),
					photos: photos.map((photo) => photo.url),
				}),
			});
			const data = (await response.json().catch(() => null)) as { error?: string } | null;
			if (!response.ok) {
				setErrorMessage(data?.error ?? "Could not send your request. Please try again or message us on WhatsApp.");
				setIsSubmitting(false);
				return;
			}
			onCancel();
			router.refresh();
		} catch {
			setErrorMessage("Could not send your request. Please try again or message us on WhatsApp.");
			setIsSubmitting(false);
		}
	}

	const fieldClass =
		"w-full rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-3 py-2 text-[13px] text-[var(--color-ink-900)] focus:border-[var(--color-accent-500)] focus:outline-none";

	return (
		<form onSubmit={(event) => void handleSubmit(event)} className="space-y-4 border-t border-[var(--color-ink-100)] p-4 md:p-5" noValidate>
			<fieldset>
				<legend className="text-[12px] font-semibold text-[var(--color-ink-800)]">What do you need?</legend>
				<div className="mt-2 flex flex-wrap gap-2">
					{availableTypes.map((option) => (
						<label
							key={option}
							className={classNames(
								"tap inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-md)] border px-3 py-2 text-[12.5px] font-medium",
								type === option
									? "border-[var(--color-accent-500)] bg-[var(--color-accent-50)] text-[var(--color-accent-800)]"
									: "border-[var(--color-ink-200)] text-[var(--color-ink-700)]",
							)}
						>
							<input
								type="radio"
								name="claim-type"
								value={option}
								checked={type === option}
								onChange={() => {
									setType(option);
									setQuantities({});
								}}
								className="sr-only"
							/>
							{option === "warranty" ? <ShieldCheck size={13} /> : <RotateCcw size={13} />}
							{RETURN_REQUEST_TYPE_LABELS[option]}
						</label>
					))}
				</div>
			</fieldset>

			<fieldset>
				<legend className="text-[12px] font-semibold text-[var(--color-ink-800)]">Items</legend>
				<ul className="mt-2 space-y-2">
					{eligibleItems.map((item) => {
						const selected = quantities[item.orderItemId] ?? 0;
						const closesAt = item.windows[type].closesAt;
						return (
							<li key={item.orderItemId} className="flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-ink-100)] px-3 py-2">
								<input
									id={`claim-item-${item.orderItemId}`}
									type="checkbox"
									checked={selected > 0}
									onChange={(event) => setQuantities((previous) => ({ ...previous, [item.orderItemId]: event.target.checked ? 1 : 0 }))}
									className="size-4 accent-[var(--color-accent-600)]"
								/>
								<label htmlFor={`claim-item-${item.orderItemId}`} className="min-w-0 flex-1 text-[13px]">
									<span className="font-semibold text-[var(--color-ink-900)]">{item.productName}</span>
									<span className="block text-[11.5px] text-[var(--color-ink-500)]">
										{item.variantSummary}
										{closesAt ? ` · until ${formatStorefrontDate(closesAt)}` : ""}
									</span>
								</label>
								{item.claimableQuantity > 1 && selected > 0 ? (
									<select
										aria-label={`Quantity for ${item.productName}`}
										value={selected}
										onChange={(event) => setQuantities((previous) => ({ ...previous, [item.orderItemId]: Number(event.target.value) }))}
										className="rounded-[var(--radius-sm)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-2 py-1 text-[12.5px]"
									>
										{Array.from({ length: item.claimableQuantity }, (_, index) => index + 1).map((quantity) => (
											<option key={quantity} value={quantity}>
												{quantity}
											</option>
										))}
									</select>
								) : null}
							</li>
						);
					})}
				</ul>
			</fieldset>

			<div className="grid gap-3 md:grid-cols-2">
				<label className="block text-[12px] font-semibold text-[var(--color-ink-800)]">
					Reason
					<select value={reason} onChange={(event) => setReason(event.target.value as ReturnRequestReason)} className={classNames(fieldClass, "mt-1 font-normal")}>
						{RETURN_REQUEST_REASONS.map((option) => (
							<option key={option} value={option}>
								{RETURN_REQUEST_REASON_LABELS[option]}
							</option>
						))}
					</select>
				</label>
				<div className="text-[12px] font-semibold text-[var(--color-ink-800)]">
					Photos <span className="font-normal text-[var(--color-ink-500)]">(optional, up to {RETURN_REQUEST_MAX_PHOTOS})</span>
					<div className="mt-1 flex flex-wrap items-center gap-2">
						{photos.map((photo) => (
							<span
								key={photo.url}
								className="inline-flex items-center gap-1 rounded-full bg-[var(--color-canvas-deep)] px-2 py-1 text-[11.5px] font-normal text-[var(--color-ink-700)]"
							>
								<span className="max-w-[120px] truncate">{photo.name}</span>
								<button type="button" aria-label={`Remove ${photo.name}`} onClick={() => setPhotos((previous) => previous.filter((entry) => entry.url !== photo.url))}>
									<X size={12} />
								</button>
							</span>
						))}
						{photos.length < RETURN_REQUEST_MAX_PHOTOS ? (
							<label className="tap inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-md)] border border-dashed border-[var(--color-ink-300)] px-3 py-1.5 text-[12px] font-medium text-[var(--color-ink-700)]">
								<ImagePlus size={13} />
								{isUploading ? "Uploading…" : "Add photos"}
								<input
									type="file"
									accept={RETURN_PHOTO_CONTENT_TYPES.join(",")}
									multiple
									className="sr-only"
									onChange={(event) => void handleFiles(event)}
									disabled={isUploading}
								/>
							</label>
						) : null}
					</div>
				</div>
			</div>

			<label className="block text-[12px] font-semibold text-[var(--color-ink-800)]">
				Tell us what happened
				<textarea
					value={details}
					onChange={(event) => setDetails(event.target.value.slice(0, RETURN_REQUEST_DETAILS_MAX_LENGTH))}
					rows={3}
					className={classNames(fieldClass, "mt-1 font-normal")}
					placeholder="e.g. The screen flickers after a few minutes of use."
				/>
			</label>

			{errorMessage ? (
				<p role="alert" className="text-[12px] text-[var(--color-danger-700)]">
					{errorMessage}
				</p>
			) : null}

			<div className="flex flex-wrap items-center gap-2">
				<Button type="submit" variant="primary" size="sm" isLoading={isSubmitting} disabled={isUploading || selectedItems.length === 0}>
					Send request
				</Button>
				<Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={isSubmitting}>
					Cancel
				</Button>
			</div>
		</form>
	);
}
