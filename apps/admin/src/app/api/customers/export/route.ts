/**
 * GET /api/customers/export?query=&segment= — streamed customer CSV with the
 * same search / segment as the customers workspace, plus order count,
 * lifetime spend (REVENUE_STATUSES, net of refunds) and loyalty balance.
 * Needs `customer_view` + `data_export`; `no-store`; audit-logged.
 */
import { connectDB, Customer } from "@store/db";
import { csvDataRow, csvHeaderRow, MAX_INPUT_LENGTH, type CsvColumn } from "@store/shared";

import { csvFilename, streamCsvResponse } from "@/lib/csv/csvResponse";
import { csvStoreDateTime, csvWholeNumber } from "@/lib/csv/csvFormat";
import { recordExport, requireExportSession } from "@/lib/csv/exportGuard";
import type { CustomerLean } from "@/lib/serializers/customer";
import { attachCustomerStats, buildCustomerFilter, type CustomerSegment } from "@/lib/server/customerListQuery";
import type { AdminCustomerSummary } from "@/types/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BATCH_SIZE = 500;

const CUSTOMER_COLUMNS: CsvColumn<AdminCustomerSummary>[] = [
	{ header: "customer_id", value: (customer) => customer.id },
	{ header: "name", value: (customer) => customer.name },
	{ header: "phone", value: (customer) => customer.phoneNumber },
	{ header: "city", value: (customer) => customer.city },
	{ header: "loyalty_member", value: (customer) => customer.isLoyaltyMember },
	{ header: "loyalty_balance", value: (customer) => customer.loyaltyBalance },
	{ header: "loyalty_lifetime_earned", value: (customer) => customer.loyaltyLifetimeEarned },
	{ header: "orders", value: (customer) => customer.orderCount },
	{ header: "lifetime_spend", value: (customer) => csvWholeNumber(customer.lifetimeSpendRupees) },
	{ header: "last_order_at", value: (customer) => csvStoreDateTime(customer.lastOrderAt) },
	{ header: "created_at", value: (customer) => csvStoreDateTime(customer.createdAt) },
];

export async function GET(request: Request) {
	const { actor, response } = await requireExportSession("customer_view");
	if (response) {
		return response;
	}

	const url = new URL(request.url);
	const search = (url.searchParams.get("query") ?? "").trim().slice(0, MAX_INPUT_LENGTH);
	const segmentParam = url.searchParams.get("segment");
	const segment: CustomerSegment = segmentParam === "loyalty" || segmentParam === "active" ? segmentParam : "all";

	await connectDB();
	const filter = await buildCustomerFilter({ search, segment });

	async function* rows(): AsyncGenerator<string> {
		yield csvHeaderRow(CUSTOMER_COLUMNS);
		const cursor = Customer.find(filter).sort({ createdAt: -1 }).lean<CustomerLean[]>().cursor({ batchSize: BATCH_SIZE });
		let batch: CustomerLean[] = [];
		const flush = async function* () {
			if (batch.length === 0) return;
			const summaries = await attachCustomerStats(batch);
			batch = [];
			for (const summary of summaries) {
				yield csvDataRow(CUSTOMER_COLUMNS, summary);
			}
		};
		try {
			for await (const doc of cursor) {
				batch.push(doc as unknown as CustomerLean);
				if (batch.length >= BATCH_SIZE) {
					yield* flush();
				}
			}
			yield* flush();
		} finally {
			await cursor.close();
		}
	}

	recordExport(actor, "customer", "Customers CSV", [search && `query=${search}`, segment !== "all" && `segment=${segment}`].filter(Boolean).join("&") || "all customers");
	return streamCsvResponse(csvFilename("customers"), rows());
}
