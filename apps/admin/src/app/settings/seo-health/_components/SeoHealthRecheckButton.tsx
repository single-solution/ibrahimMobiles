"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@store/ui";

import { apiFetch } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";

/** Clears the cached report + storefront probes, then re-renders with fresh probes. */
export function SeoHealthRecheckButton() {
	const router = useRouter();
	const toast = useToast();
	const [busy, setBusy] = useState(false);

	async function handleClick() {
		if (busy) return;
		setBusy(true);
		try {
			await apiFetch("/api/seo/health/refresh", { method: "POST" });
			router.replace("/settings/seo-health?refresh=1");
			router.refresh();
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Couldn't re-run the SEO checks");
		} finally {
			setBusy(false);
		}
	}

	return (
		<Button type="button" variant="secondary" size="sm" isLoading={busy} leadingIcon={<RefreshCw size={13} />} onClick={() => void handleClick()}>
			Re-check now
		</Button>
	);
}
