/**
 * GET /api/reports/export?report=<id>&preset=|from=&to= — one Reports table
 * as CSV. Reports: brand, grade, category, city, payment, sell-through,
 * stock-age, oldest-stock. Needs `data_export`; `no-store`; audit-logged.
 */
import { badRequest, formatCsvRow, getPaymentMethodLabel, type CsvCell } from "@store/shared";

import { requireSession } from "@/lib/api/requireSession";
import { csvDownloadResponse, csvFilename } from "@/lib/csv/csvResponse";
import { recordExport } from "@/lib/csv/exportGuard";
import { resolveReportRange } from "@/lib/reports/reportMath";
import { loadSalesReport, SALES_DIMENSIONS, type SalesDimension, type SalesRow } from "@/lib/server/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const REPORT_IDS = [...SALES_DIMENSIONS, "sell-through", "stock-age", "oldest-stock"] as const;
type ReportId = (typeof REPORT_IDS)[number];

function isReportId(value: string | null): value is ReportId {
	return value !== null && (REPORT_IDS as readonly string[]).includes(value);
}

function toCsv(header: string[], rows: CsvCell[][]): string {
	return formatCsvRow(header) + rows.map((row) => formatCsvRow(row)).join("");
}

function salesCsv(dimension: SalesDimension, rows: SalesRow[]): string {
	const lineLevel = dimension === "brand" || dimension === "grade" || dimension === "category";
	const header = [dimension, "orders", "units", lineLevel ? "line_sales" : "net_revenue", "share_percent"];
	if (lineLevel) header.push("sales_with_cost", "cost", "gross_margin", "margin_percent", "cost_coverage_percent");
	return toCsv(
		header,
		rows.map((row) => {
			const label = dimension === "payment" ? getPaymentMethodLabel(row.label) : row.label;
			const cells: CsvCell[] = [label, row.orders, row.units, Math.round(row.revenue), row.sharePercent];
			if (lineLevel) cells.push(Math.round(row.revenueWithCost ?? 0), Math.round(row.cost ?? 0), Math.round(row.margin ?? 0), row.marginPercent ?? null, row.costCoverage ?? null);
			return cells;
		}),
	);
}

export async function GET(request: Request) {
	const { actor, response } = await requireSession("data_export");
	if (response) {
		return response;
	}
	const url = new URL(request.url);
	const report = url.searchParams.get("report");
	if (!isReportId(report)) {
		return badRequest(`report must be one of: ${REPORT_IDS.join(", ")}.`);
	}
	const range = resolveReportRange({ preset: url.searchParams.get("preset"), from: url.searchParams.get("from"), to: url.searchParams.get("to") });
	const data = await loadSalesReport(range);

	let body: string;
	if ((SALES_DIMENSIONS as readonly string[]).includes(report)) {
		body = salesCsv(report as SalesDimension, data.byDimension[report as SalesDimension]);
	} else if (report === "sell-through") {
		body = toCsv(
			["brand", "units_sold", "units_on_hand", "sell_through_percent"],
			data.sellThroughByBrand.map((row) => [row.label, row.unitsSold, row.unitsOnHand, row.sellThrough]),
		);
	} else if (report === "stock-age") {
		body = toCsv(
			["age", "variants", "units", "retail_value", "cost_value"],
			data.stockAge.map((row) => [row.label, row.variants, row.units, Math.round(row.retailValue), Math.round(row.costValue)]),
		);
	} else {
		body = toCsv(
			["product", "variant", "units", "age_days", "price_rupees"],
			data.oldestStock.map((row) => [row.productName, row.variantLabel, row.units, row.ageDays, row.priceRupees]),
		);
	}

	recordExport(actor, "order", `Report CSV: ${report}`, `${range.from} → ${range.to}`);
	return csvDownloadResponse(csvFilename(`report-${report}-${range.from}-to-${range.to}`), body);
}
