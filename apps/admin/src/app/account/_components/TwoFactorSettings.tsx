"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, ShieldAlert, ShieldCheck } from "lucide-react";

import { formatStorefrontDate } from "@store/shared";
import { Button } from "@store/ui";
import { FormSection } from "@/components/forms/FormSection";
import { TextField } from "@/components/forms/TextField";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiError } from "@/lib/api";

interface TwoFactorStatus {
	enabled: boolean;
	enabledAt: string | null;
	recoveryCodesLeft: number;
	required: boolean;
	pendingSetup: boolean;
	encryptionAvailable: boolean;
}

interface SetupPayload {
	secret: string;
	formattedSecret: string;
	otpauthUri: string;
	issuer: string;
}

const PASSWORD_MAX_CHARS = 128;
const CODE_MAX_CHARS = 16;

async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
	const toast = useToast();
	return (
		<div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--color-warning-200,var(--color-ink-100))] bg-[var(--color-canvas-deep)] p-4">
			<p className="text-[12.5px] font-semibold text-[var(--color-ink-900)]">Save these recovery codes now</p>
			<p className="text-xs text-[var(--color-ink-500)]">
				Each code signs you in once if you lose your phone. They won&apos;t be shown again — store them in a password manager or print them.
			</p>
			<ul className="grid grid-cols-2 gap-2 font-mono text-[13px] tabular-nums text-[var(--color-ink-900)]">
				{codes.map((code) => (
					<li key={code} className="rounded bg-[var(--color-surface)] px-2 py-1 text-center">
						{code}
					</li>
				))}
			</ul>
			<div className="flex flex-wrap justify-end gap-2">
				<Button
					type="button"
					variant="secondary"
					size="sm"
					leadingIcon={<Copy size={14} />}
					onClick={async () => {
						const copied = await copyText(codes.join("\n"));
						if (copied) {
							toast.success("Recovery codes copied.");
						} else {
							toast.danger("Copy failed — select and copy them manually.");
						}
					}}
				>
					Copy codes
				</Button>
				<Button type="button" variant="primary" size="sm" onClick={onDone}>
					I&apos;ve saved them
				</Button>
			</div>
		</div>
	);
}

/**
 * TOTP two-factor sign-in: enrol (secret + otpauth link, confirm first code),
 * regenerate recovery codes, turn off. No QR library is bundled — the
 * `otpauth://` link opens authenticator apps on the same device and the
 * secret can be typed in manually.
 */
export function TwoFactorSettings() {
	const toast = useToast();
	const [status, setStatus] = useState<TwoFactorStatus | null>(null);
	const [setup, setSetup] = useState<SetupPayload | null>(null);
	const [code, setCode] = useState("");
	const [currentPassword, setCurrentPassword] = useState("");
	const [busy, setBusy] = useState(false);
	const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
	const [manageMode, setManageMode] = useState<"regenerate" | "disable" | null>(null);

	const load = useCallback(async () => {
		try {
			setStatus(await apiFetch<TwoFactorStatus>("/api/account/two-factor"));
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Failed to load two-factor status.");
		}
	}, [toast]);

	useEffect(() => {
		let cancelled = false;
		apiFetch<TwoFactorStatus>("/api/account/two-factor")
			.then((loaded) => {
				if (!cancelled) setStatus(loaded);
			})
			.catch((error) => {
				if (!cancelled) toast.danger(error instanceof ApiError ? error.message : "Failed to load two-factor status.");
			});
		return () => {
			cancelled = true;
		};
	}, [toast]);

	function resetInputs() {
		setCode("");
		setCurrentPassword("");
	}

	async function startSetup() {
		if (busy) return;
		setBusy(true);
		try {
			setSetup(await apiFetch<SetupPayload>("/api/account/two-factor", { method: "POST", json: { action: "setup" } }));
			resetInputs();
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Could not start setup.");
		} finally {
			setBusy(false);
		}
	}

	async function submit(action: "enable" | "regenerate" | "disable", event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy) return;
		setBusy(true);
		try {
			const result = await apiFetch<{ enabled: boolean; recoveryCodes?: string[] }>("/api/account/two-factor", {
				method: "POST",
				json: { action, code: code.trim(), currentPassword },
			});
			resetInputs();
			setSetup(null);
			setManageMode(null);
			if (result.recoveryCodes) {
				setRecoveryCodes(result.recoveryCodes);
			}
			toast.success(action === "enable" ? "Two-factor sign-in is on." : action === "disable" ? "Two-factor sign-in is off." : "New recovery codes issued.");
			await load();
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "That didn't work — try again.");
		} finally {
			setBusy(false);
		}
	}

	const credentialFields = (codeLabel: string, codeHint: string) => (
		<>
			<TextField
				label={codeLabel}
				value={code}
				onChange={(event) => setCode(event.target.value)}
				required
				maxLength={CODE_MAX_CHARS}
				placeholder="123 456"
				autoComplete="one-time-code"
				inputMode="text"
				hint={codeHint}
			/>
			<TextField
				label="Current password"
				type="password"
				value={currentPassword}
				onChange={(event) => setCurrentPassword(event.target.value)}
				required
				maxLength={PASSWORD_MAX_CHARS}
				autoComplete="current-password"
			/>
		</>
	);

	return (
		<div id="two-factor" className="scroll-mt-4">
			<FormSection
				title="Two-factor sign-in"
				description="Ask for a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, …) after your password."
			>
				{status === null ? (
					<p className="text-xs text-[var(--color-ink-500)]">Loading…</p>
				) : (
					<>
						{status.required && !status.enabled ? (
							<p
								role="alert"
								className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-danger-200)] bg-[var(--color-danger-50)] px-3 py-2.5 text-[12.5px] text-[var(--color-danger-700)]"
							>
								<ShieldAlert size={16} className="mt-0.5 shrink-0" />
								Your role must use two-factor sign-in. Set it up below to continue using the admin console.
							</p>
						) : null}

						{recoveryCodes ? <RecoveryCodes codes={recoveryCodes} onDone={() => setRecoveryCodes(null)} /> : null}

						{status.enabled ? (
							<>
								<p className="flex items-center gap-2 text-[12.5px] text-[var(--color-ink-800)]">
									<ShieldCheck size={16} className="text-[var(--color-success-600,var(--color-accent-700))]" />
									On{status.enabledAt ? ` since ${formatStorefrontDate(status.enabledAt)}` : ""} · {status.recoveryCodesLeft} recovery code
									{status.recoveryCodesLeft === 1 ? "" : "s"} left
								</p>
								{manageMode === null ? (
									<div className="flex flex-wrap justify-end gap-2">
										<Button type="button" variant="secondary" size="sm" onClick={() => setManageMode("regenerate")}>
											New recovery codes
										</Button>
										{status.required ? null : (
											<Button type="button" variant="secondary" size="sm" onClick={() => setManageMode("disable")}>
												Turn off
											</Button>
										)}
									</div>
								) : (
									<form onSubmit={(event) => void submit(manageMode, event)} className="space-y-3">
										{credentialFields(
											"Authentication code",
											manageMode === "disable" ? "A code from your app, or a recovery code." : "A code from your authenticator app. Your old recovery codes stop working.",
										)}
										<div className="flex justify-end gap-2">
											<Button
												type="button"
												variant="secondary"
												size="sm"
												onClick={() => {
													setManageMode(null);
													resetInputs();
												}}
											>
												Cancel
											</Button>
											<Button type="submit" variant="primary" size="sm" isLoading={busy}>
												{manageMode === "disable" ? "Turn off two-factor" : "Issue new codes"}
											</Button>
										</div>
									</form>
								)}
							</>
						) : setup ? (
							<form onSubmit={(event) => void submit("enable", event)} className="space-y-3">
								<ol className="list-decimal space-y-2 pl-5 text-[12.5px] text-[var(--color-ink-700)]">
									<li>
										In your authenticator app, add an account.{" "}
										<a href={setup.otpauthUri} className="font-medium text-[var(--color-accent-700)] underline underline-offset-2">
											Open in authenticator app
										</a>{" "}
										(on this device) or enter this key manually (time-based, 6 digits):
										<span className="mt-1.5 flex items-center gap-2">
											<code className="rounded bg-[var(--color-canvas-deep)] px-2 py-1 font-mono text-[13px] tracking-wider text-[var(--color-ink-900)]">
												{setup.formattedSecret}
											</code>
											<Button
												type="button"
												variant="secondary"
												size="sm"
												leadingIcon={<Copy size={14} />}
												onClick={async () => {
													if (await copyText(setup.secret)) {
														toast.success("Key copied.");
													}
												}}
											>
												Copy
											</Button>
										</span>
										<span className="mt-1 block text-[11.5px] text-[var(--color-ink-500)]">Account name: {setup.issuer}</span>
									</li>
									<li>Enter the 6-digit code the app shows, plus your password.</li>
								</ol>
								{credentialFields("Code from the app", "Codes refresh every 30 seconds.")}
								<div className="flex justify-end gap-2">
									<Button type="button" variant="secondary" size="sm" onClick={() => setSetup(null)}>
										Cancel
									</Button>
									<Button type="submit" variant="primary" size="sm" isLoading={busy}>
										Turn on
									</Button>
								</div>
							</form>
						) : (
							<>
								<p className="text-[12.5px] text-[var(--color-ink-600)]">Off. Anyone with your password can sign in.</p>
								{status.encryptionAvailable ? null : (
									<p className="text-xs text-[var(--color-danger-700)]">The server needs SETTINGS_ENCRYPTION_KEY configured before two-factor can be turned on.</p>
								)}
								<div className="flex justify-end">
									<Button type="button" variant="primary" size="sm" isLoading={busy} disabled={!status.encryptionAvailable} onClick={() => void startSetup()}>
										Set up two-factor
									</Button>
								</div>
							</>
						)}
					</>
				)}
			</FormSection>
		</div>
	);
}
