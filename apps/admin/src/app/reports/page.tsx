import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Download } from "lucide-react";
import { classNames, formatCurrencyAmount, formatStoreNumber, getPaymentMethodLabel } from "@store/shared";

import { adminDefaultPageClass } from "@/components/shared/workspaceUi";
import { resolveReportRange, type ReportRange } from "@/lib/reports/reportMath";
import { loadSalesReport, SALES_DIMENSION_LABELS, SALES_DIMENSIONS, type SalesDimension, type SalesRow } from "@/lib/server/reports";
import { requirePagePermission } from "@/lib/server/requirePageSession";
import { firstParam, type AdminPageSearchParams } from "@/lib/server/searchParams";

import { ReportRangePicker } from "./_components/ReportRangePicker";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reports" };

const LINE_LEVEL: ReadonlySet<SalesDimension> = new Set(["brand", "grade", "category"]);

function formatPercent(value: number | null | undefined): string {
	return value === null || value === undefined ? "—" : `${value}%`;
}

function rangeQuery(range: ReportRange): string {
	return range.preset ? `preset=${range.preset}` : `from=${range.from}&to=${range.to}`;
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<AdminPageSearchParams> }) {
	await requirePagePermission("data_export", "/reports");
	const params = await searchParams;
	const range = resolveReportRange({ preset: firstParam(params.preset), from: firstParam(params.from), to: firstParam(params.to) });
	const dimensionParam = firstParam(params.dim);
	const dimension: SalesDimension = (SALES_DIMENSIONS as readonly string[]).includes(dimensionParam) ? (dimensionParam as SalesDimension) : "brand";

	return (
		<div className={adminDefaultPageClass}>
			<div className="mx-auto max-w-[1400px] space-y-5 pb-10">
				<header className="flex flex-wrap items-end justify-between gap-3">
					<div>
						<p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--color-accent-700)]">Reports</p>
						<h1 className="mt-1 text-[20px] font-semibold tracking-tight text-[var(--color-ink-900)]">Sales, stock & returns</h1>
						<p className="mt-0.5 text-[12px] text-[var(--color-ink-500)]">
							{range.from} → {range.to} · store time zone · confirmed → delivered orders only
						</p>
					</div>
					<ReportRangePicker preset={range.preset} from={range.from} to={range.to} />
				</header>
				<Suspense key={`${range.from}-${range.to}-${dimension}`} fallback={<ReportsSkeleton />}>
					<ReportsBody range={range} dimension={dimension} />
				</Suspense>
			</div>
		</div>
	);
}

async function ReportsBody({ range, dimension }: { range: ReportRange; dimension: SalesDimension }) {
	const report = await loadSalesReport(range);
	const query = rangeQuery(range);
	const exportHref = (id: string) => `/api/reports/export?report=${id}&${query}`;
	const rows = report.byDimension[dimension];
	const lineLevel = LINE_LEVEL.has(dimension);

	return (
		<div className="space-y-5">
			<section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
				<Stat label="Net revenue" value={formatCurrencyAmount(report.totals.netRevenue)} hint="After refunds" />
				<Stat label="Orders" value={formatStoreNumber(report.totals.orders)} />
				<Stat label="Units sold" value={formatStoreNumber(report.totals.units)} />
				<Stat
					label="Gross margin"
					value={report.totals.costCoverage ? formatCurrencyAmount(report.totals.margin) : "—"}
					hint={
						report.totals.costCoverage
							? `${formatPercent(report.totals.marginPercent)} · cost on ${formatPercent(report.totals.costCoverage)} of units`
							: "Add unit costs on variants"
					}
				/>
				<Stat
					label="Return rate"
					value={formatPercent(report.returns.returnRate)}
					hint={`${formatStoreNumber(report.returns.returnClaimOrders)} of ${formatStoreNumber(report.returns.deliveredOrders)} delivered`}
				/>
			</section>

			<Card
				title="Sales breakdown"
				subtitle={lineLevel ? "Line sales = unit price × qty, before order discounts, shipping and refunds." : "Order-level net revenue (after refunds)."}
				action={<ExportLink href={exportHref(dimension)} />}
			>
				<div className="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Break sales down by">
					{SALES_DIMENSIONS.map((id) => (
						<Link
							key={id}
							role="tab"
							aria-selected={id === dimension}
							href={`/reports?${query}&dim=${id}`}
							scroll={false}
							className={classNames(
								"rounded-full px-2.5 py-1 text-[11px] font-semibold",
								id === dimension ? "bg-[var(--color-ink-900)] text-white" : "border border-[var(--color-ink-200)] text-[var(--color-ink-600)] hover:bg-[var(--color-canvas-deep)]",
							)}
						>
							{SALES_DIMENSION_LABELS[id]}
						</Link>
					))}
				</div>
				<SalesTable dimension={dimension} rows={rows} lineLevel={lineLevel} />
			</Card>

			<div className="grid gap-5 xl:grid-cols-2">
				<Card title="Sell-through by brand" subtitle="Units sold in the period ÷ (sold + still in stock)." action={<ExportLink href={exportHref("sell-through")} />}>
					<Table
						head={["Brand", "Sold", "In stock", "Sell-through"]}
						rows={report.sellThroughByBrand.map((row) => [row.label, formatStoreNumber(row.unitsSold), formatStoreNumber(row.unitsOnHand), formatPercent(row.sellThrough)])}
						empty="No stock or sales in this period."
					/>
				</Card>
				<Card title="Stock age" subtitle="Sellable units by days since last restock (or since the variant was added)." action={<ExportLink href={exportHref("stock-age")} />}>
					<Table
						head={["Age", "Variants", "Units", "Retail value", "Cost value"]}
						rows={report.stockAge.map((row) => [
							row.label,
							formatStoreNumber(row.variants),
							formatStoreNumber(row.units),
							formatCurrencyAmount(row.retailValue),
							row.costValue > 0 ? formatCurrencyAmount(row.costValue) : "—",
						])}
						empty="Nothing in stock."
					/>
				</Card>
			</div>

			<div className="grid gap-5 xl:grid-cols-2">
				<Card title="Oldest stock" subtitle="Sellable variants that have waited longest — candidates for a price drop." action={<ExportLink href={exportHref("oldest-stock")} />}>
					<Table
						head={["Product", "Variant", "Units", "Days", "Price"]}
						rows={report.oldestStock.map((row) => [
							<Link key={row.productId} href={`/products?product=${row.productId}`} className="font-medium text-[var(--color-accent-700)] hover:underline">
								{row.productName}
							</Link>,
							row.variantLabel,
							formatStoreNumber(row.units),
							formatStoreNumber(row.ageDays),
							formatCurrencyAmount(row.priceRupees),
						])}
						empty="Nothing in stock."
					/>
				</Card>
				<Card title="Returns" subtitle="Orders placed in the period that reached the customer.">
					<Table
						head={["Measure", "Orders"]}
						rows={[
							["Delivered (or came back)", formatStoreNumber(report.returns.deliveredOrders)],
							["Returned or return / exchange claim", formatStoreNumber(report.returns.returnClaimOrders)],
							["Marked returned", formatStoreNumber(report.returns.returnedOrders)],
							["Return to origin (refused / undeliverable)", formatStoreNumber(report.returns.rtoOrders)],
							["Warranty claims", formatStoreNumber(report.returns.warrantyClaims)],
							["Return rate", formatPercent(report.returns.returnRate)],
						]}
						empty=""
					/>
				</Card>
			</div>
		</div>
	);
}

function SalesTable({ dimension, rows, lineLevel }: { dimension: SalesDimension; rows: SalesRow[]; lineLevel: boolean }) {
	const head = [SALES_DIMENSION_LABELS[dimension], "Orders", "Units", lineLevel ? "Line sales" : "Net revenue", "Share"];
	if (lineLevel) head.push("Gross margin", "Margin %", "Cost known");
	return (
		<Table
			head={head}
			rows={rows.map((row) => {
				const cells: ReactNode[] = [
					dimension === "payment" ? getPaymentMethodLabel(row.label) : row.label,
					formatStoreNumber(row.orders),
					formatStoreNumber(row.units),
					formatCurrencyAmount(row.revenue),
					formatPercent(row.sharePercent),
				];
				if (lineLevel) {
					const hasCost = (row.costCoverage ?? 0) > 0;
					cells.push(hasCost ? formatCurrencyAmount(row.margin ?? 0) : "—", hasCost ? formatPercent(row.marginPercent) : "—", formatPercent(row.costCoverage));
				}
				return cells;
			})}
			empty="No sales in this period."
		/>
	);
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
	return (
		<div className="rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] px-4 py-3 shadow-[var(--shadow-sm)]">
			<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ink-500)]">{label}</p>
			<p className="mt-1 text-[20px] font-semibold tabular-nums tracking-tight text-[var(--color-ink-900)]">{value}</p>
			{hint ? <p className="mt-0.5 text-[11px] text-[var(--color-ink-500)]">{hint}</p> : null}
		</div>
	);
}

function Card({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
	return (
		<section className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
			<header className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-4 py-3">
				<div>
					<h2 className="text-[13.5px] font-semibold text-[var(--color-ink-900)]">{title}</h2>
					{subtitle ? <p className="mt-0.5 text-[11px] text-[var(--color-ink-500)]">{subtitle}</p> : null}
				</div>
				{action}
			</header>
			<div className="p-4">{children}</div>
		</section>
	);
}

function ExportLink({ href }: { href: string }) {
	return (
		<a href={href} download className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-accent-700)] hover:text-[var(--color-accent-800)]">
			<Download size={12} aria-hidden /> CSV
		</a>
	);
}

function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
	if (rows.length === 0) {
		return <p className="py-4 text-center text-[12px] text-[var(--color-ink-500)]">{empty}</p>;
	}
	return (
		<div className="overflow-x-auto">
			<table className="w-full text-left text-[12.5px]">
				<thead>
					<tr className="border-b border-[var(--color-ink-100)] text-[10px] uppercase tracking-[0.12em] text-[var(--color-ink-500)]">
						{head.map((cell, index) => (
							<th key={cell} className={classNames("px-2 py-1.5 font-semibold", index > 0 && "text-right")}>
								{cell}
							</th>
						))}
					</tr>
				</thead>
				<tbody className="divide-y divide-[var(--color-ink-100)]">
					{rows.map((cells, rowIndex) => (
						<tr key={rowIndex}>
							{cells.map((cell, index) => (
								<td key={index} className={classNames("px-2 py-1.5", index > 0 ? "text-right tabular-nums" : "font-medium text-[var(--color-ink-900)]")}>
									{cell}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function ReportsSkeleton() {
	return (
		<div className="animate-pulse space-y-5" aria-hidden>
			<div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
				{Array.from({ length: 5 }, (_, index) => (
					<div key={index} className="h-20 rounded-[var(--radius-lg)] bg-[var(--color-ink-50)]" />
				))}
			</div>
			<div className="h-72 rounded-[var(--radius-lg)] bg-[var(--color-ink-50)]" />
			<div className="grid gap-5 xl:grid-cols-2">
				<div className="h-56 rounded-[var(--radius-lg)] bg-[var(--color-ink-50)]" />
				<div className="h-56 rounded-[var(--radius-lg)] bg-[var(--color-ink-50)]" />
			</div>
		</div>
	);
}
