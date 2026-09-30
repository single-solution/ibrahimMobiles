import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, ArrowUpRight, CheckCircle2, CircleAlert, Hand } from "lucide-react";
import { SEO_HEALTH_GROUPS, compareSeoHealthStatus, formatStorefrontDateTime, type SeoHealthCheck, type SeoHealthReport, type SeoHealthStatus } from "@store/shared";

import { StatusPill, type StatusTone } from "@/components/shared/StatusPill";
import { Skeleton } from "@/components/ui/Skeleton";
import { adminDefaultPageClass } from "@/components/shared/workspaceUi";
import { loadSeoHealthCached } from "@/lib/cached";
import { loadSeoHealth } from "@/lib/server/seoHealth";
import { requirePagePermission } from "@/lib/server/requirePageSession";

import { SeoHealthRecheckButton } from "./_components/SeoHealthRecheckButton";

export const dynamic = "force-dynamic";

interface SeoHealthSearchParams {
	refresh?: string;
}

const STATUS_TONE: Record<SeoHealthStatus, StatusTone> = { ok: "success", warning: "warn", error: "danger" };
const STATUS_LABEL: Record<SeoHealthStatus, string> = { ok: "OK", warning: "Needs attention", error: "Broken" };

export default async function SeoHealthPage({ searchParams }: { searchParams?: Promise<SeoHealthSearchParams> }) {
	await requirePagePermission("settings_view", "/settings/seo-health");
	const refresh = ((await searchParams) ?? {}).refresh === "1";

	return (
		<div className={adminDefaultPageClass}>
			<div className="mx-auto max-w-[1100px] space-y-5 pb-10">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div>
						<Link
							href="/settings?tab=seo"
							className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--color-accent-700)] hover:text-[var(--color-accent-800)]"
						>
							<ArrowLeft size={12} /> Store Identity & SEO
						</Link>
						<h1 className="mt-1 text-[20px] font-semibold leading-tight tracking-tight text-[var(--color-ink-900)] md:text-[22px]">SEO health checklist</h1>
						<p className="mt-1 max-w-[680px] text-[12.5px] text-[var(--color-ink-600)]">
							Everything search engines, Google Shopping, Maps and AI assistants need from the shop. Work top to bottom — each item says what we found, why it matters and the exact
							steps to fix it.
						</p>
					</div>
					<SeoHealthRecheckButton />
				</div>
				<Suspense key={refresh ? "fresh" : "cached"} fallback={<SeoHealthPageFallback />}>
					<SeoHealthBody refresh={refresh} />
				</Suspense>
			</div>
		</div>
	);
}

async function SeoHealthBody({ refresh }: { refresh: boolean }) {
	const report = refresh ? await loadSeoHealth({ forceProbes: true }) : await loadSeoHealthCached();
	return <SeoHealthReportView report={report} />;
}

function SeoHealthReportView({ report }: { report: SeoHealthReport }) {
	const { summary } = report;
	return (
		<>
			<section className="grid gap-3 rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] sm:grid-cols-4 md:p-5">
				<SummaryTile label="Score" value={`${summary.score}/100`} />
				<SummaryTile label="Broken" value={String(summary.error)} tone={summary.error > 0 ? "text-danger-700" : undefined} />
				<SummaryTile label="Needs attention" value={String(summary.warning)} tone={summary.warning > 0 ? "text-caution-800" : undefined} />
				<SummaryTile label="Passing" value={`${summary.ok} of ${summary.total}`} tone="text-[var(--color-success-800)]" />
				<p className="text-[11px] text-[var(--color-ink-500)] sm:col-span-4">
					Checked {formatStorefrontDateTime(report.checkedAt)} against{" "}
					<a href={report.siteUrl} target="_blank" rel="noreferrer" className="font-semibold text-[var(--color-accent-700)] hover:underline">
						{report.siteUrl}
					</a>
					. Storefront checks are cached for 10 minutes — press “Re-check now” after a fix.
				</p>
			</section>

			{SEO_HEALTH_GROUPS.map((group) => {
				const checks = report.checks.filter((check) => check.group === group.id).sort((a, b) => compareSeoHealthStatus(a.status, b.status));
				if (checks.length === 0) return null;
				const failing = checks.filter((check) => check.status !== "ok").length;
				return (
					<section key={group.id} className="space-y-2">
						<div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
							<div>
								<h2 className="text-[14px] font-semibold text-[var(--color-ink-900)]">{group.label}</h2>
								<p className="text-[11.5px] text-[var(--color-ink-500)]">{group.description}</p>
							</div>
							<span className="text-[11px] font-semibold text-[var(--color-ink-500)]">{failing === 0 ? "All passing" : `${failing} to fix`}</span>
						</div>
						<ul className="space-y-2">
							{checks.map((check) => (
								<SeoHealthCheckCard key={check.id} check={check} />
							))}
						</ul>
					</section>
				);
			})}
		</>
	);
}

function SummaryTile({ label, value, tone }: { label: string; value: string; tone?: string }) {
	return (
		<div>
			<p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">{label}</p>
			<p className={`mt-0.5 text-[20px] font-semibold tabular-nums leading-tight ${tone ?? "text-[var(--color-ink-900)]"}`}>{value}</p>
		</div>
	);
}

function StatusIcon({ check }: { check: SeoHealthCheck }) {
	if (check.status === "error") return <CircleAlert size={15} className="text-danger-600" aria-hidden />;
	if (check.status === "warning") return <AlertTriangle size={15} className="text-caution-600" aria-hidden />;
	if (check.manual) return <Hand size={15} className="text-[var(--color-ink-500)]" aria-hidden />;
	return <CheckCircle2 size={15} className="text-positive-600" aria-hidden />;
}

function SeoHealthCheckCard({ check }: { check: SeoHealthCheck }) {
	const failing = check.status !== "ok";
	return (
		<li id={check.id} className="scroll-mt-4">
			<details
				open={failing}
				className="group overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)] open:shadow-[var(--shadow-sm)]"
			>
				<summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 hover:bg-[var(--color-canvas-deep)] md:px-5 [&::-webkit-details-marker]:hidden">
					<span className="mt-0.5 shrink-0">
						<StatusIcon check={check} />
					</span>
					<div className="min-w-0 flex-1">
						<div className="flex flex-wrap items-center gap-2">
							<p className="text-[13px] font-semibold text-[var(--color-ink-900)]">{check.title}</p>
							<StatusPill tone={STATUS_TONE[check.status]}>{STATUS_LABEL[check.status]}</StatusPill>
							{check.manual ? <StatusPill tone="neutral">Verify manually</StatusPill> : null}
						</div>
						<p className="mt-0.5 text-[12px] text-[var(--color-ink-600)]">{check.summary}</p>
					</div>
					<span className="shrink-0 pt-0.5 text-[11px] font-semibold text-[var(--color-accent-700)] group-open:hidden">Show steps</span>
					<span className="hidden shrink-0 pt-0.5 text-[11px] font-semibold text-[var(--color-ink-500)] group-open:inline">Hide</span>
				</summary>
				<div className="space-y-3 border-t border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-4 py-3 md:px-5">
					<div>
						<p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">Why it matters</p>
						<p className="mt-0.5 text-[12px] text-[var(--color-ink-700)]">{check.whyItMatters}</p>
					</div>
					<div>
						<p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">{failing ? "How to fix" : "How it's set up"}</p>
						<ol className="mt-1 list-decimal space-y-1 pl-5 text-[12px] text-[var(--color-ink-800)]">
							{check.steps.map((step, index) => (
								<li key={index}>{step}</li>
							))}
						</ol>
					</div>
					{check.sampleItems && check.sampleItems.length > 0 ? (
						<div>
							<p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--color-ink-500)]">
								{typeof check.count === "number" && check.count > check.sampleItems.length ? `First ${check.sampleItems.length} of ${check.count}` : "Items"}
							</p>
							<ul className="mt-1 space-y-0.5">
								{check.sampleItems.map((item) => (
									<li key={`${item.href}-${item.label}`}>
										<Link href={item.href} className="text-[12px] font-medium text-[var(--color-accent-700)] hover:underline">
											{item.label}
										</Link>
									</li>
								))}
							</ul>
						</div>
					) : null}
					{check.links.length > 0 ? (
						<div className="flex flex-wrap gap-2 pt-1">
							{check.links.map((link) =>
								link.external ? (
									<a
										key={link.href}
										href={link.href}
										target="_blank"
										rel="noreferrer"
										className="inline-flex items-center gap-1 rounded-[var(--radius-full)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--color-ink-800)] hover:bg-[var(--color-canvas-deep)]"
									>
										{link.label} <ArrowUpRight size={11} />
									</a>
								) : (
									<Link
										key={link.href}
										href={link.href}
										className="inline-flex items-center gap-1 rounded-[var(--radius-full)] bg-[var(--color-accent-100)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--color-accent-800)] hover:bg-[var(--color-accent-200)]"
									>
										{link.label}
									</Link>
								),
							)}
						</div>
					) : null}
				</div>
			</details>
		</li>
	);
}

function SeoHealthPageFallback() {
	return (
		<div className="space-y-3">
			<Skeleton className="h-24 w-full" />
			{Array.from({ length: 6 }).map((_, index) => (
				<Skeleton key={index} className="h-16 w-full" />
			))}
		</div>
	);
}
