"use client";

import { useEffect, useState } from "react";

import { Button } from "@store/ui";
import { FormSection } from "@/components/forms/FormSection";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/roleCatalog";
import type { AdminUser } from "@/types/models";

interface SecurityPolicy {
	require2faForRoles: AdminUser["role"][];
	roles: AdminUser["role"][];
	canManage: boolean;
}

/** Owner-only: which roles must use two-factor sign-in (`security.require2faForRoles`). */
export function TeamSecurityPolicy() {
	const toast = useToast();
	const [policy, setPolicy] = useState<SecurityPolicy | null>(null);
	const [selected, setSelected] = useState<Set<AdminUser["role"]>>(new Set());
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		let cancelled = false;
		apiFetch<SecurityPolicy>("/api/settings/security")
			.then((loaded) => {
				if (!cancelled) {
					setPolicy(loaded);
					setSelected(new Set(loaded.require2faForRoles));
				}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, []);

	if (!policy?.canManage) {
		return null;
	}

	async function save() {
		if (saving) return;
		setSaving(true);
		try {
			const saved = await apiFetch<SecurityPolicy>("/api/settings/security", { method: "PUT", json: { require2faForRoles: [...selected] } });
			setPolicy(saved);
			setSelected(new Set(saved.require2faForRoles));
			toast.success("Team security policy saved.");
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : "Failed to save the policy.");
		} finally {
			setSaving(false);
		}
	}

	return (
		<FormSection
			title="Team two-factor policy"
			description="Require two-factor sign-in for these roles. Members who haven't set it up are sent to their account page until they do. Owners include super-admins."
		>
			<fieldset className="space-y-2">
				<legend className="sr-only">Roles that must use two-factor sign-in</legend>
				{policy.roles.map((role) => (
					<label key={role} className="flex items-center gap-2 text-[12.5px] text-[var(--color-ink-800)]">
						<input
							type="checkbox"
							checked={selected.has(role)}
							onChange={(event) => {
								const next = new Set(selected);
								if (event.target.checked) {
									next.add(role);
								} else {
									next.delete(role);
								}
								setSelected(next);
							}}
						/>
						{ROLE_LABEL[role] ?? role}
					</label>
				))}
			</fieldset>
			<div className="flex justify-end">
				<Button type="button" variant="primary" size="sm" isLoading={saving} onClick={() => void save()}>
					Save policy
				</Button>
			</div>
		</FormSection>
	);
}
