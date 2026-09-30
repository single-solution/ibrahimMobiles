"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ImageUp } from "lucide-react";
import { formatStorefrontDateTime, PAYMENT_PROOF_CONTENT_TYPES, PAYMENT_PROOF_REFERENCE_MAX_CHARS, validatePaymentProofFile } from "@store/shared";
import { Button } from "@store/ui";

import { Card } from "@/components/ui/Card";
import type { Order } from "@/lib/core/orderSerializer";

interface PaymentProofUploadProps {
	orderNumber: string;
	proof?: Order["paymentProof"];
}

/**
 * Bank-transfer screenshot upload for an unpaid order. The file goes
 * browser → storage with a presigned PUT (`/api/account/payment-proofs`),
 * then the URL + optional reference are saved on the order. The WhatsApp
 * option in the payment instructions card stays available.
 */
export function PaymentProofUpload({ orderNumber, proof }: PaymentProofUploadProps) {
	const router = useRouter();
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [file, setFile] = useState<File | null>(null);
	const [reference, setReference] = useState(proof?.reference ?? "");
	const [isSaving, setIsSaving] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const [savedAt, setSavedAt] = useState<string | null>(proof?.uploadedAt ?? null);

	function handleFile(event: ChangeEvent<HTMLInputElement>) {
		const picked = event.target.files?.[0] ?? null;
		setErrorMessage(null);
		if (picked) {
			const problem = validatePaymentProofFile({ type: picked.type, size: picked.size });
			if (problem) {
				setErrorMessage(problem);
				setFile(null);
				event.target.value = "";
				return;
			}
		}
		setFile(picked);
	}

	async function handleSubmit() {
		if (!file || isSaving) {
			return;
		}
		setIsSaving(true);
		setErrorMessage(null);
		try {
			const ticketResponse = await fetch("/api/account/payment-proofs", {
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
				throw new Error("Upload failed. Please try again or send the screenshot on WhatsApp.");
			}
			const saveResponse = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/payment-proof`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ url: ticket.publicUrl, reference: reference.trim() || undefined }),
			});
			const saved = (await saveResponse.json().catch(() => null)) as { paymentProof?: { uploadedAt: string }; error?: string } | null;
			if (!saveResponse.ok) {
				throw new Error(saved?.error ?? "Could not save the screenshot.");
			}
			setSavedAt(saved?.paymentProof?.uploadedAt ?? new Date().toISOString());
			setFile(null);
			if (fileInputRef.current) {
				fileInputRef.current.value = "";
			}
			router.refresh();
		} catch (error) {
			setErrorMessage(error instanceof Error ? error.message : "Upload failed. Please try again.");
		} finally {
			setIsSaving(false);
		}
	}

	return (
		<Card className="p-4 md:p-5">
			<div className="flex items-center gap-2">
				<span className="grid size-8 place-items-center rounded-[var(--radius-md)] bg-[var(--color-accent-100)] text-[var(--color-accent-700)]">
					<ImageUp size={14} />
				</span>
				<p className="text-[13px] font-semibold text-[var(--color-ink-900)]">Upload your payment screenshot</p>
			</div>
			{savedAt ? (
				<p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-[var(--color-success-800)]">
					<CheckCircle2 size={13} />
					Screenshot received {formatStorefrontDateTime(savedAt)} — we&rsquo;ll confirm your order once the transfer is verified. You can upload a new one if needed.
				</p>
			) : (
				<p className="mt-2 max-w-prose text-[12.5px] text-[var(--color-ink-500)]">
					Paid already? Attach the transfer screenshot here instead of sending it on WhatsApp — either works.
				</p>
			)}
			<div className="mt-3 space-y-3">
				<input
					ref={fileInputRef}
					type="file"
					accept={PAYMENT_PROOF_CONTENT_TYPES.join(",")}
					onChange={handleFile}
					disabled={isSaving}
					aria-label="Payment screenshot"
					className="block w-full text-[12.5px] text-[var(--color-ink-700)] file:mr-3 file:rounded-[var(--radius-md)] file:border-0 file:bg-[var(--color-canvas-deep)] file:px-3 file:py-2 file:text-[12.5px] file:font-semibold file:text-[var(--color-ink-800)]"
				/>
				<label className="block">
					<span className="text-[12px] font-semibold text-[var(--color-ink-700)]">Transaction reference (optional)</span>
					<input
						type="text"
						value={reference}
						onChange={(event) => setReference(event.target.value)}
						maxLength={PAYMENT_PROOF_REFERENCE_MAX_CHARS}
						placeholder="e.g. TID / IBFT reference"
						disabled={isSaving}
						className="mt-1.5 w-full rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-3 py-2 text-[13.5px] text-[var(--color-ink-900)]"
					/>
				</label>
				{errorMessage ? (
					<p role="alert" className="text-[12.5px] text-[var(--color-danger-700)]">
						{errorMessage}
					</p>
				) : null}
				<Button type="button" variant="primary" size="sm" onClick={() => void handleSubmit()} disabled={!file || isSaving} isLoading={isSaving}>
					{savedAt ? "Replace screenshot" : "Send screenshot"}
				</Button>
			</div>
		</Card>
	);
}
