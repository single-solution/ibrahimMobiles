"use client";

import { useId, useRef, useState } from "react";
import { BellRing, Check } from "lucide-react";

import { isStoreMobileNumber, STORE_PHONE_EXAMPLE, type StockAlertType } from "@store/shared";

import { Input } from "@/components/ui/Input";
import { useIsSignedIn } from "@/lib/auth/useIsSignedIn";

interface StockAlertFormProps {
	productId: string;
	variantId: string;
	isInStock: boolean;
	priceRupees: number;
}

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "done"; phone: string } | { kind: "error"; message: string };

/**
 * "Notify me on WhatsApp": sold-out variants get a back-in-stock alert,
 * in-stock ones a (collapsed) price-drop alert. Signed-in customers use the
 * account number; guests type a mobile number (validated here and on the
 * server). Keyed by variant, so switching options resets the form.
 */
export function StockAlertForm(props: StockAlertFormProps) {
	return <StockAlertFormInner key={`${props.variantId}:${props.isInStock ? "in" : "out"}`} {...props} />;
}

function StockAlertFormInner({ productId, variantId, isInStock }: StockAlertFormProps) {
	const signedIn = useIsSignedIn();
	const type: StockAlertType = isInStock ? "price" : "stock";
	const [isExpanded, setIsExpanded] = useState(!isInStock);
	const [phone, setPhone] = useState("");
	const [phoneError, setPhoneError] = useState<string | null>(null);
	const [status, setStatus] = useState<Status>({ kind: "idle" });
	const phoneRef = useRef<HTMLInputElement>(null);
	const headingId = useId();

	async function subscribe(event: React.FormEvent) {
		event.preventDefault();
		if (!signedIn && !isStoreMobileNumber(phone)) {
			setPhoneError(`Enter a valid mobile number, e.g. ${STORE_PHONE_EXAMPLE}.`);
			phoneRef.current?.focus();
			return;
		}
		setPhoneError(null);
		setStatus({ kind: "sending" });
		try {
			const response = await fetch("/api/stock-alerts", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ productId, variantId, type, ...(signedIn ? {} : { phone }) }),
			});
			const data = (await response.json().catch(() => null)) as { phone?: string; error?: string } | null;
			if (!response.ok) {
				setStatus({ kind: "error", message: data?.error ?? "Could not save your alert. Please try again." });
				return;
			}
			setStatus({ kind: "done", phone: data?.phone ?? "" });
		} catch {
			setStatus({ kind: "error", message: "Could not save your alert. Check your connection and try again." });
		}
	}

	if (status.kind === "done") {
		return (
			<p
				role="status"
				className="flex items-start gap-2 rounded-[var(--radius-lg)] border border-[var(--color-success-200)] bg-[var(--color-success-50)] px-3 py-2.5 text-[13px] text-[var(--color-success-800)]"
			>
				<Check size={15} aria-hidden className="mt-0.5 shrink-0" />
				<span>
					Done — we&rsquo;ll WhatsApp {status.phone || "you"} {type === "stock" ? "when this option is back in stock" : "if its price drops"}. Every message has a link to stop
					alerts.
				</span>
			</p>
		);
	}

	if (!isExpanded) {
		return (
			<button
				type="button"
				onClick={() => setIsExpanded(true)}
				className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--color-accent-700)] hover:underline"
			>
				<BellRing size={13} aria-hidden /> Alert me on WhatsApp if the price drops
			</button>
		);
	}

	return (
		<form
			onSubmit={(event) => void subscribe(event)}
			aria-labelledby={headingId}
			noValidate
			className="rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-3 shadow-[var(--shadow-sm)]"
		>
			<p id={headingId} className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-ink-900)]">
				<BellRing size={14} aria-hidden className="text-[var(--color-accent-700)]" />
				{type === "stock" ? "Sold out — get a WhatsApp alert when it's back" : "Get a WhatsApp alert if the price drops"}
			</p>
			<div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-start">
				{signedIn ? null : (
					<Input
						ref={phoneRef}
						label="Mobile number"
						value={phone}
						onChange={(event) => setPhone(event.target.value)}
						type="tel"
						inputMode="tel"
						autoComplete="tel"
						placeholder={STORE_PHONE_EXAMPLE}
						error={phoneError}
						inputSize="sm"
						className="sm:flex-1"
					/>
				)}
				<button
					type="submit"
					disabled={status.kind === "sending" || signedIn === null}
					className="tap focus-ring inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--color-whatsapp)] px-4 text-[13px] font-semibold text-[var(--color-on-dark)] hover:bg-[var(--color-whatsapp-dark)] disabled:opacity-60 sm:self-end"
				>
					{status.kind === "sending" ? "Saving…" : "Notify me on WhatsApp"}
				</button>
			</div>
			{status.kind === "error" ? (
				<p role="alert" className="mt-2 text-[12.5px] text-[var(--color-danger-700)]">
					{status.message}
				</p>
			) : null}
			<p className="mt-2 text-[11.5px] text-[var(--color-ink-500)]">One message per alert. Stop any time from the link in the message.</p>
		</form>
	);
}
