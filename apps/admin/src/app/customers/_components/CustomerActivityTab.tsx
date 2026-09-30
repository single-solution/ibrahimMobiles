"use client";

import Link from "next/link";
import { formatActivityAction, resolveResourceUrl } from "@/lib/activityLabels";
import { formatTimeAgo } from "@store/shared";
import type { AdminActivityEntry } from "@/types/models";
import { ActivityDetailGrid } from "@/components/shared/ActivityDetailGrid";

function getResourceLink(entry: AdminActivityEntry) {
	const label = entry.resourceLabel || entry.resourceType;
	const href = resolveResourceUrl(entry.resourceType, entry.resourceId);
	if (href) {
		return (
			<Link href={href} className="hover:text-[var(--color-accent-700)] hover:underline">
				{label}
			</Link>
		);
	}
	return <span>{label}</span>;
}

export function CustomerActivityTab({ entries }: { entries: AdminActivityEntry[] }) {
	if (entries.length === 0) {
		return (
			<p className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-ink-200)] px-4 py-8 text-center text-xs text-[var(--color-ink-500)]">
				No activity recorded for this customer yet.
			</p>
		);
	}
	return (
		<ul className="space-y-2">
			{entries.map((entry) => (
				<li key={entry.id} className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-3 py-2 text-xs">
					<p className="font-semibold text-[var(--color-ink-900)]">
						{formatActivityAction(entry.action)} · {getResourceLink(entry)}
					</p>
					<p className="text-[10px] text-[var(--color-ink-500)]">
						{entry.actorName} · {formatTimeAgo(entry.createdAt)}
					</p>
					<ActivityDetailGrid detail={entry.detail || ""} />
				</li>
			))}
		</ul>
	);
}
