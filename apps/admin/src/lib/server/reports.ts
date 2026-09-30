/**
 * Admin Reports — sales by brand / grade / category / city / payment, sell-
 * through, stock age, return rate and gross margin over a store-calendar
 * range. Read-only aggregations; every sales figure uses the shared
 * `REVENUE_STATUSES` (confirmed → delivered).
 *
 *   - Brand / grade / category are **line-level gross sales** (unit price ×
 *     quantity, before order-level discounts, shipping and refunds) — the
 *     only honest way to split an order across products.
 *   - City / payment are **order-level net revenue** (total − refunds), the
 *     same figure as the dashboard.
 *   - Margin uses each variant's current `costRupees` (admin-entered; no cost
 *     history is kept), only over lines that have a cost — coverage is shown.
 *   - Stock age = days since `restockedAt`, falling back to the variant's
 *     creation time (`_id` timestamp).
 */
import { connectDB, Order, Product } from "@store/db";
import { ORDER_NET_REVENUE_EXPR, revenueStatusMatch } from "@store/shared";

import { loadCatalogLabelMaps, type CatalogLabelMaps } from "@/lib/products/variantCatalogRows";
import { grossMargin, percentOf, sellThroughPercent, STOCK_AGE_BUCKETS, stockAgeBucket, stockAgeDays, type ReportRange, type StockAgeBucketId } from "@/lib/reports/reportMath";

export const SALES_DIMENSIONS = ["brand", "grade", "category", "city", "payment"] as const;
export type SalesDimension = (typeof SALES_DIMENSIONS)[number];

export const SALES_DIMENSION_LABELS: Record<SalesDimension, string> = {
	brand: "Brand",
	grade: "Grade",
	category: "Category",
	city: "City",
	payment: "Payment method",
};

export interface SalesRow {
	key: string;
	label: string;
	orders: number;
	units: number;
	revenue: number;
	/** Revenue of the lines that have a cost (line-level dimensions only). */
	revenueWithCost?: number;
	cost?: number;
	margin?: number;
	marginPercent?: number | null;
	/** Share of units that have a cost (0–100). */
	costCoverage?: number | null;
	sharePercent: number | null;
}

export interface SellThroughRow {
	key: string;
	label: string;
	unitsSold: number;
	unitsOnHand: number;
	sellThrough: number | null;
}

export interface StockAgeBucketRow {
	id: StockAgeBucketId;
	label: string;
	variants: number;
	units: number;
	retailValue: number;
	costValue: number;
}

export interface OldestStockRow {
	productId: string;
	productName: string;
	variantLabel: string;
	units: number;
	ageDays: number;
	priceRupees: number;
}

export interface ReturnRateSummary {
	deliveredOrders: number;
	returnedOrders: number;
	rtoOrders: number;
	returnClaimOrders: number;
	warrantyClaims: number;
	returnRate: number | null;
}

export interface SalesReport {
	range: Pick<ReportRange, "from" | "to">;
	totals: {
		orders: number;
		units: number;
		netRevenue: number;
		lineRevenue: number;
		revenueWithCost: number;
		cost: number;
		margin: number;
		marginPercent: number | null;
		costCoverage: number | null;
	};
	byDimension: Record<SalesDimension, SalesRow[]>;
	sellThroughByBrand: SellThroughRow[];
	stockAge: StockAgeBucketRow[];
	oldestStock: OldestStockRow[];
	returns: ReturnRateSummary;
}

interface LineGroupRow {
	_id: string;
	orders: string[];
	units: number;
	revenue: number;
	revenueWithCost: number;
	cost: number;
	costUnits: number;
}

interface OrderGroupRow {
	_id: string;
	label: string;
	orders: number;
	units: number;
	revenue: number;
}

const OLDEST_STOCK_LIMIT = 15;

function rangeMatch(range: Pick<ReportRange, "start" | "end">) {
	return { ...revenueStatusMatch(), placedAt: { $gte: range.start, $lt: range.end } };
}

/** Per-line facts with brand / category / grade (snapshot first, live product as fallback) and current cost. */
function linePipeline(range: Pick<ReportRange, "start" | "end">): Record<string, unknown>[] {
	return [
		{ $match: rangeMatch(range) },
		{ $project: { items: 1 } },
		{ $unwind: "$items" },
		{
			$lookup: {
				from: "products",
				let: { productId: "$items.productId", variantId: "$items.variantId" },
				pipeline: [
					{ $match: { $expr: { $eq: ["$_id", "$$productId"] } } },
					{
						$project: {
							brandSlug: 1,
							categorySlug: 1,
							variant: { $arrayElemAt: [{ $filter: { input: { $ifNull: ["$variants", []] }, as: "v", cond: { $eq: ["$$v._id", "$$variantId"] } } }, 0] },
						},
					},
				],
				as: "product",
			},
		},
		{ $set: { product: { $arrayElemAt: ["$product", 0] } } },
		{
			$project: {
				orderId: "$_id",
				brandSlug: { $ifNull: ["$product.brandSlug", "unknown"] },
				categorySlug: { $ifNull: ["$items.categorySlug", { $ifNull: ["$product.categorySlug", "unknown"] }] },
				gradeSlug: { $ifNull: ["$items.gradeSlug", { $ifNull: ["$product.variant.gradeSlug", "unknown"] }] },
				units: "$items.quantity",
				revenue: { $multiply: ["$items.quantity", "$items.unitPriceRupees"] },
				unitCost: "$product.variant.costRupees",
			},
		},
		{
			$set: {
				hasCost: { $in: [{ $type: "$unitCost" }, ["double", "int", "long", "decimal"]] },
			},
		},
	];
}

function lineGroup(key: unknown) {
	return {
		$group: {
			_id: key,
			orders: { $addToSet: "$orderId" },
			units: { $sum: "$units" },
			revenue: { $sum: "$revenue" },
			revenueWithCost: { $sum: { $cond: ["$hasCost", "$revenue", 0] } },
			cost: { $sum: { $cond: ["$hasCost", { $multiply: ["$units", "$unitCost"] }, 0] } },
			costUnits: { $sum: { $cond: ["$hasCost", "$units", 0] } },
		},
	};
}

function toLineRows(rows: LineGroupRow[], label: (key: string) => string, lineRevenueTotal: number): SalesRow[] {
	return rows
		.map((row) => {
			const { margin, percent } = grossMargin(row.revenueWithCost, row.cost);
			return {
				key: row._id,
				label: label(row._id),
				orders: row.orders.length,
				units: row.units,
				revenue: row.revenue,
				revenueWithCost: row.revenueWithCost,
				cost: row.cost,
				margin,
				marginPercent: percent,
				costCoverage: percentOf(row.costUnits, row.units),
				sharePercent: percentOf(row.revenue, lineRevenueTotal),
			};
		})
		.sort((a, b) => b.revenue - a.revenue);
}

function gradeKeyLabel(labels: CatalogLabelMaps, key: string, categoryCount: number): string {
	const [categorySlug, gradeSlug] = key.split(":");
	const grade = labels.gradeLabel(categorySlug ?? "", gradeSlug ?? "");
	return categoryCount > 1 ? `${grade} (${labels.categoryLabel(categorySlug ?? "")})` : grade;
}

async function loadSalesByLine(range: Pick<ReportRange, "start" | "end">, labels: CatalogLabelMaps) {
	const [facet] = await Order.aggregate<{ brand: LineGroupRow[]; grade: LineGroupRow[]; category: LineGroupRow[]; total: LineGroupRow[] }>([
		...(linePipeline(range) as never[]),
		{
			$facet: {
				brand: [lineGroup("$brandSlug")],
				category: [lineGroup("$categorySlug")],
				grade: [lineGroup({ $concat: ["$categorySlug", ":", "$gradeSlug"] })],
				total: [lineGroup(null)],
			},
		},
	]);
	const total = facet?.total[0];
	const lineRevenue = total?.revenue ?? 0;
	const categoryCount = new Set((facet?.category ?? []).map((row) => row._id)).size;
	return {
		total,
		brand: toLineRows(facet?.brand ?? [], labels.brandName, lineRevenue),
		category: toLineRows(facet?.category ?? [], labels.categoryLabel, lineRevenue),
		grade: toLineRows(facet?.grade ?? [], (key) => gradeKeyLabel(labels, key, categoryCount), lineRevenue),
	};
}

async function loadSalesByOrder(range: Pick<ReportRange, "start" | "end">) {
	const units = { $sum: { $map: { input: { $ifNull: ["$items", []] }, as: "line", in: "$$line.quantity" } } };
	const [facet] = await Order.aggregate<{ city: OrderGroupRow[]; payment: OrderGroupRow[]; total: OrderGroupRow[] }>([
		{ $match: rangeMatch(range) },
		{
			$project: {
				city: { $trim: { input: { $ifNull: ["$address.city", { $ifNull: ["$customerSnapshot.city", ""] }] } } },
				payment: 1,
				units,
				revenue: ORDER_NET_REVENUE_EXPR,
			},
		},
		{
			$facet: {
				city: [{ $group: { _id: { $toLower: "$city" }, label: { $first: "$city" }, orders: { $sum: 1 }, units: { $sum: "$units" }, revenue: { $sum: "$revenue" } } }],
				payment: [{ $group: { _id: "$payment", label: { $first: "$payment" }, orders: { $sum: 1 }, units: { $sum: "$units" }, revenue: { $sum: "$revenue" } } }],
				total: [{ $group: { _id: null, label: { $first: "" }, orders: { $sum: 1 }, units: { $sum: "$units" }, revenue: { $sum: "$revenue" } } }],
			},
		},
	]);
	const total = facet?.total[0];
	const toRows = (rows: OrderGroupRow[], label: (row: OrderGroupRow) => string): SalesRow[] =>
		rows
			.map((row) => ({
				key: row._id || "unknown",
				label: label(row),
				orders: row.orders,
				units: row.units,
				revenue: row.revenue,
				sharePercent: percentOf(row.revenue, total?.revenue ?? 0),
			}))
			.sort((a, b) => b.revenue - a.revenue);
	return {
		total,
		city: toRows(facet?.city ?? [], (row) => (row.label && row.label !== "—" ? row.label : "Not given")),
		payment: toRows(facet?.payment ?? [], (row) => row.label || "unknown"),
	};
}

async function loadOnHandByBrand(): Promise<Map<string, number>> {
	const rows = await Product.aggregate<{ _id: string; units: number }>([
		{ $match: { isArchived: { $ne: true } } },
		{ $unwind: "$variants" },
		{ $match: { "variants.forceOutOfStock": { $ne: true }, "variants.quantity": { $gt: 0 } } },
		{ $group: { _id: "$brandSlug", units: { $sum: "$variants.quantity" } } },
	]);
	return new Map(rows.map((row) => [row._id, row.units]));
}

interface StockAgeLean {
	productId: string;
	productName: string;
	categorySlug: string;
	gradeSlug: string;
	attributes?: Record<string, string | string[]>;
	attributeDisplay?: Record<string, string>;
	units: number;
	priceRupees: number;
	costRupees?: number | null;
	since: Date;
}

async function loadStockAge(labels: CatalogLabelMaps, now: Date) {
	const rows = await Product.aggregate<StockAgeLean>([
		{ $match: { isArchived: { $ne: true } } },
		{ $unwind: "$variants" },
		{ $match: { "variants.forceOutOfStock": { $ne: true }, "variants.quantity": { $gt: 0 } } },
		{
			$project: {
				_id: 0,
				productId: { $toString: "$_id" },
				productName: "$name",
				categorySlug: 1,
				gradeSlug: "$variants.gradeSlug",
				attributes: "$variants.attributes",
				attributeDisplay: "$variants.attributeDisplay",
				units: "$variants.quantity",
				priceRupees: "$variants.priceRupees",
				costRupees: "$variants.costRupees",
				since: { $ifNull: ["$variants.restockedAt", { $toDate: "$variants._id" }] },
			},
		},
	]);
	const buckets = new Map<StockAgeBucketId, StockAgeBucketRow>(
		STOCK_AGE_BUCKETS.map((bucket) => [bucket.id, { id: bucket.id, label: bucket.label, variants: 0, units: 0, retailValue: 0, costValue: 0 }]),
	);
	const withAge = rows.map((row) => ({ row, ageDays: stockAgeDays(new Date(row.since), now) }));
	for (const { row, ageDays } of withAge) {
		const bucket = buckets.get(stockAgeBucket(ageDays))!;
		bucket.variants += 1;
		bucket.units += row.units;
		bucket.retailValue += row.units * row.priceRupees;
		bucket.costValue += typeof row.costRupees === "number" ? row.units * row.costRupees : 0;
	}
	const oldest = withAge
		.sort((a, b) => b.ageDays - a.ageDays)
		.slice(0, OLDEST_STOCK_LIMIT)
		.map(({ row, ageDays }) => {
			const attributes = Object.entries(row.attributes ?? {})
				.map(([slug, value]) => row.attributeDisplay?.[slug] ?? (Array.isArray(value) ? value.join("/") : value))
				.join(" · ");
			return {
				productId: row.productId,
				productName: row.productName,
				variantLabel: [labels.gradeLabel(row.categorySlug, row.gradeSlug), attributes].filter(Boolean).join(" · "),
				units: row.units,
				ageDays,
				priceRupees: row.priceRupees,
			};
		});
	return { buckets: [...buckets.values()], oldest };
}

async function loadReturnRate(range: Pick<ReportRange, "start" | "end">): Promise<ReturnRateSummary> {
	// Orders placed in range that reached the customer (ever delivered, or came back).
	const [row] = await Order.aggregate<{ delivered: number; returned: number; rto: number; claimed: number; warranty: number }>([
		{ $match: { placedAt: { $gte: range.start, $lt: range.end }, $or: [{ status: { $in: ["delivered", "returned"] } }, { "timeline.status": "delivered" }] } },
		{
			// Guarded: an absent `returnrequests` collection simply yields no claims.
			$lookup: {
				from: "returnrequests",
				let: { orderId: "$_id" },
				pipeline: [{ $match: { $expr: { $and: [{ $eq: ["$orderId", "$$orderId"] }, { $ne: ["$status", "rejected"] }] } } }, { $project: { type: 1 } }],
				as: "claims",
			},
		},
		{
			$group: {
				_id: null,
				delivered: { $sum: 1 },
				returned: { $sum: { $cond: [{ $eq: ["$status", "returned"] }, 1, 0] } },
				rto: { $sum: { $cond: [{ $eq: ["$returnReason", "rto"] }, 1, 0] } },
				claimed: {
					$sum: {
						$cond: [
							{
								$or: [
									{ $eq: ["$status", "returned"] },
									{ $gt: [{ $size: { $filter: { input: "$claims", as: "claim", cond: { $in: ["$$claim.type", ["return", "exchange"]] } } } }, 0] },
								],
							},
							1,
							0,
						],
					},
				},
				warranty: { $sum: { $size: { $filter: { input: "$claims", as: "claim", cond: { $eq: ["$$claim.type", "warranty"] } } } } },
			},
		},
	]);
	const delivered = row?.delivered ?? 0;
	return {
		deliveredOrders: delivered,
		returnedOrders: row?.returned ?? 0,
		rtoOrders: row?.rto ?? 0,
		returnClaimOrders: row?.claimed ?? 0,
		warrantyClaims: row?.warranty ?? 0,
		returnRate: percentOf(row?.claimed ?? 0, delivered),
	};
}

export async function loadSalesReport(range: ReportRange, now: Date = new Date()): Promise<SalesReport> {
	await connectDB();
	const labels = await loadCatalogLabelMaps();
	const [lines, orders, onHand, stock, returns] = await Promise.all([
		loadSalesByLine(range, labels),
		loadSalesByOrder(range),
		loadOnHandByBrand(),
		loadStockAge(labels, now),
		loadReturnRate(range),
	]);

	const soldByBrand = new Map(lines.brand.map((row) => [row.key, row.units]));
	const brandKeys = new Set([...soldByBrand.keys(), ...onHand.keys()]);
	const sellThroughByBrand = [...brandKeys]
		.map((key) => {
			const unitsSold = soldByBrand.get(key) ?? 0;
			const unitsOnHand = onHand.get(key) ?? 0;
			return { key, label: labels.brandName(key), unitsSold, unitsOnHand, sellThrough: sellThroughPercent(unitsSold, unitsOnHand) };
		})
		.sort((a, b) => b.unitsSold - a.unitsSold || b.unitsOnHand - a.unitsOnHand);

	const lineTotal = lines.total;
	const { margin, percent } = grossMargin(lineTotal?.revenueWithCost ?? 0, lineTotal?.cost ?? 0);
	return {
		range: { from: range.from, to: range.to },
		totals: {
			orders: orders.total?.orders ?? 0,
			units: orders.total?.units ?? 0,
			netRevenue: orders.total?.revenue ?? 0,
			lineRevenue: lineTotal?.revenue ?? 0,
			revenueWithCost: lineTotal?.revenueWithCost ?? 0,
			cost: lineTotal?.cost ?? 0,
			margin,
			marginPercent: percent,
			costCoverage: percentOf(lineTotal?.costUnits ?? 0, lineTotal?.units ?? 0),
		},
		byDimension: { brand: lines.brand, grade: lines.grade, category: lines.category, city: orders.city, payment: orders.payment },
		sellThroughByBrand,
		stockAge: stock.buckets,
		oldestStock: stock.oldest,
		returns,
	};
}
