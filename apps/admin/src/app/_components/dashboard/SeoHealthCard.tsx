import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, Search } from "lucide-react";
import { classNames, topSeoHealthIssues, type SeoHealthCheck, type SeoHealthReport, type SeoHealthStatus } from "@store/shared";

const SEO_HEALTH_HREF = "/settings/seo-health";
const PREVIEW_LIMIT = 4;

const ROW_TONE: Record<Exclude<SeoHealthStatus, "ok">, string> = {
	error: "bg-danger-500/15 text-danger-700",
	warning: "bg-caution-500/15 text-caution-800",
};

const BADGE_TONE: Record<SeoHealthStatus, string> = {
	error: "bg-danger-500 text-white",
	warning: "bg-caution-500 text-white",
	ok: "bg-positive-500 text-white",
};

/** Compact dashboard card — worst status, error/warning counts and the top failing SEO checks. */
export function SeoHealthCard({ report }: { report: SeoHealthReport }) {
	const { summary } = report;
	const failing = summary.error + summary.warning;

	if (failing === 0) {
		return (
			<Link
				href={SEO_HEALTH_HREF}
				className="tap flex flex-wrap items-center justify-between gap-3 border-l-2 border-positive-500 bg-[var(--color-surface)] px-4 py-3 transition-colors hover:bg-[var(--color-canvas-deep)] md:px-5 md:py-4"
			>
				<div className="flex items-center gap-3">
					<span className="text-positive-600">
						<CheckCircle2 size={16} />
					</span>
					<div className="leading-tight">
						<p className="text-[13px] font-semibold text-[var(--color-ink-900)] md:text-sm">SEO checks all pass</p>
						<p className="mt-0.5 text-[11px] text-[var(--color-ink-500)] md:text-[11.5px]">
							{summary.total} checks · score {summary.score}/100
						</p>
					</div>
				</div>
				<span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--color-accent-700)]">
					Checklist <ArrowRight size={11} />
				</span>
			</Link>
		);
	}

	const preview = topSeoHealthIssues(report, PREVIEW_LIMIT);
	const remaining = failing - preview.length;
	const counts = [
		summary.error > 0 ? `${summary.error} ${summary.error === 1 ? "error" : "errors"}` : "",
		summary.warning > 0 ? `${summary.warning} ${summary.warning === 1 ? "warning" : "warnings"}` : "",
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<section
			title={`${failing} SEO checks need attention`}
			className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]"
		>
			<header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-ink-100)] bg-[var(--color-canvas-deep)] px-4 py-2.5 md:px-5">
				<div className="flex items-center gap-2">
					<Search size={14} className="text-[var(--color-ink-600)]" aria-hidden />
					<p className="text-[13px] font-semibold md:text-sm">SEO health</p>
					<span className={classNames("inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none", BADGE_TONE[summary.worstStatus])}>
						{failing}
					</span>
					<span className="text-[11px] text-[var(--color-ink-500)]">{counts}</span>
				</div>
				<Link href={SEO_HEALTH_HREF} className="tap inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--color-accent-700)] hover:text-[var(--color-accent-800)]">
					Open SEO checklist <ArrowRight size={11} />
				</Link>
			</header>
			<ul className="reveal-stagger divide-y divide-[var(--color-ink-100)]">
				{preview.map((check) => (
					<SeoHealthRow key={check.id} check={check} />
				))}
			</ul>
			{remaining > 0 ? (
				<div className="flex items-center justify-between gap-2 border-t border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-4 py-2 md:px-5">
					<p className="text-[11px] text-[var(--color-ink-600)] md:text-[11.5px]">{remaining === 1 ? "1 more SEO check to review" : `${remaining} more SEO checks to review`}</p>
					<Link href={SEO_HEALTH_HREF} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-accent-700)] hover:text-[var(--color-accent-800)]">
						Review all <ArrowRight size={11} />
					</Link>
				</div>
			) : null}
		</section>
	);
}

function SeoHealthRow({ check }: { check: SeoHealthCheck }) {
	const tone = check.status === "ok" ? ROW_TONE.warning : ROW_TONE[check.status];
	return (
		<li>
			<Link href={`${SEO_HEALTH_HREF}#${check.id}`} className="tap">
				<div title={check.summary} className="reveal flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--color-canvas-deep)] md:px-5">
					<span className={classNames("grid size-6 shrink-0 place-items-center rounded-[var(--radius-sm)]", tone)} aria-hidden>
						<AlertTriangle size={12} />
					</span>
					<div className="min-w-0 flex-1 leading-tight">
						<p className="truncate text-[12.5px] font-medium text-[var(--color-ink-900)]">{check.title}</p>
						<p className="mt-0.5 truncate text-[11px] text-[var(--color-ink-500)]">{check.summary}</p>
					</div>
					<span className="shrink-0 text-[11px] font-semibold text-[var(--color-accent-700)]" aria-hidden>
						Fix
					</span>
				</div>
			</Link>
		</li>
	);
}
