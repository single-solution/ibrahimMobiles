"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Tag } from "lucide-react";
import { WorkspaceCatalogPaneHeader, WorkspaceEmptyPane, WorkspaceFilterChip, WorkspaceFrame, WorkspacePrimaryAction, WorkspaceSearchField } from "@/components/shared/workspaceUi";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import { pingNavigationProgress } from "@/lib/navigation/navigationProgress";
import type { AdminOffer } from "@/types/models";

import { OfferCard } from "./OfferCard";
import { OfferDrawer } from "./OfferDrawer";
import { getOfferStatus, STATUS_FILTERS, type DrawerState, type OfferStatusFilter } from "./offersHelpers";

interface OffersProps {
	offers: AdminOffer[];
}

export function Offers({ offers }: OffersProps) {
	const router = useRouter();
	const toast = useToast();
	const [drawer, setDrawer] = useState<DrawerState>(null);
	const [toDelete, setToDelete] = useState<AdminOffer | null>(null);

	const [query, setQuery] = useState("");
	const [statusFilter, setStatusFilter] = useState<OfferStatusFilter>("all");
	const deferredQuery = useDeferredValue(query);

	const [now] = useState(() => Date.now());

	const counts = useMemo(() => {
		const tally: Record<OfferStatusFilter, number> = {
			all: offers.length,
			live: 0,
			scheduled: 0,
			expired: 0,
			hidden: 0,
		};
		for (const offer of offers) {
			tally[getOfferStatus(offer, now)] += 1;
		}
		return tally;
	}, [offers, now]);

	const visibleOffers = useMemo(() => {
		const term = deferredQuery.trim().toLowerCase();
		return offers.filter((offer) => {
			if (statusFilter !== "all" && getOfferStatus(offer, now) !== statusFilter) {
				return false;
			}
			if (!term) {
				return true;
			}
			return `${offer.title} ${offer.description} ${offer.badgeLabel} ${offer.discountLabel}`.toLowerCase().includes(term);
		});
	}, [offers, deferredQuery, statusFilter, now]);

	function refresh() {
		pingNavigationProgress();
		router.refresh();
	}

	async function handleDelete() {
		if (!toDelete) {
			return;
		}
		try {
			await apiFetch(`/api/offers/${toDelete.id}`, { method: "DELETE" });
			toast.warn(`"${toDelete.title}" deleted`);
			setToDelete(null);
			refresh();
		} catch (error) {
			toast.danger(error instanceof Error ? error.message : "Failed to delete offer");
		}
	}

	return (
		<WorkspaceFrame>
			<WorkspaceCatalogPaneHeader
				title={
					<div className="flex min-w-0 items-center gap-1.5">
						<Tag size={15} className="shrink-0 text-[var(--color-accent-700)]" />
						<h2 className="text-sm font-semibold text-[var(--color-ink-900)]">Offers &amp; deals</h2>
					</div>
				}
				subtitle={`${visibleOffers.length} shown · ${offers.length} total`}
				search={
					<WorkspaceSearchField
						value={query}
						onChange={setQuery}
						placeholder="Search offers…"
						aria-label="Search offers"
						className="min-w-0 flex-1 sm:max-w-[14rem] sm:flex-none"
					/>
				}
				action={<WorkspacePrimaryAction label="New offer" iconElement={<Plus size={14} />} onClick={() => setDrawer({ mode: "new" })} />}
				filters={STATUS_FILTERS.map((filter) => (
					<WorkspaceFilterChip key={filter.id} label={filter.label} count={counts[filter.id]} isActive={statusFilter === filter.id} onClick={() => setStatusFilter(filter.id)} />
				))}
			/>
			<div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
				{visibleOffers.length === 0 ? (
					<WorkspaceEmptyPane iconElement={<Tag size={22} />} title="No offers found" description="Create promotional bundles or holiday deals to display on the storefront." />
				) : (
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
						{visibleOffers.map((offer) => (
							<OfferCard
								key={offer.id}
								offer={offer}
								status={getOfferStatus(offer, now)}
								onEdit={(step) => setDrawer({ mode: "edit", offer, step })}
								onDelete={() => setToDelete(offer)}
								onToggled={refresh}
							/>
						))}
					</div>
				)}
			</div>

			{drawer ? (
				<OfferDrawer
					state={drawer}
					allOffers={offers}
					onClose={() => setDrawer(null)}
					onSaved={() => {
						setDrawer(null);
						refresh();
					}}
				/>
			) : null}

			<ConfirmDialog
				isOpen={toDelete !== null}
				title="Delete offer?"
				message={
					<>
						This will remove <strong>{toDelete?.title}</strong> from the storefront immediately.
					</>
				}
				tone="danger"
				confirmLabel="Delete offer"
				onConfirm={handleDelete}
				onCancel={() => setToDelete(null)}
			/>
		</WorkspaceFrame>
	);
}
