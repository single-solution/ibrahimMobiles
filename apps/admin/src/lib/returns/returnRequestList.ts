import { connectDB, ReturnRequest } from "@store/db";
import { escapeRegex, isReturnRequestStatus, isReturnRequestType, MAX_INPUT_LENGTH } from "@store/shared";

import type { ListResponse } from "@/lib/api/listOptions";
import { summariseReturnRequest, type AdminReturnRequestSummary, type ReturnRequestLean } from "@/lib/serializers/returnRequest";

export interface ReturnRequestListQuery {
	status?: string | null;
	type?: string | null;
	search?: string | null;
	page?: number;
	limit?: number;
}

/** "open" = every status still being worked on. */
const OPEN_FILTER = ["requested", "approved", "received"];

/** One page of the admin Returns queue (shared by the SSR seed and `GET /api/return-requests`). */
export async function loadReturnRequestPage(query: ReturnRequestListQuery): Promise<ListResponse<AdminReturnRequestSummary>> {
	await connectDB();
	const page = Math.max(1, query.page ?? 1);
	const limit = Math.min(100, Math.max(1, query.limit ?? 30));
	const filter: Record<string, unknown> = {};
	if (query.status === "open") {
		filter.status = { $in: OPEN_FILTER };
	} else if (isReturnRequestStatus(query.status)) {
		filter.status = query.status;
	}
	if (isReturnRequestType(query.type)) {
		filter.type = query.type;
	}
	const search = (query.search ?? "").trim().slice(0, MAX_INPUT_LENGTH);
	if (search) {
		const pattern = escapeRegex(search);
		filter.$or = [
			{ orderNumber: { $regex: pattern, $options: "i" } },
			{ "customerSnapshot.name": { $regex: pattern, $options: "i" } },
			{ "customerSnapshot.phoneNumber": { $regex: pattern, $options: "i" } },
		];
	}
	const [docs, total] = await Promise.all([
		ReturnRequest.find(filter)
			.sort({ createdAt: -1 })
			.skip((page - 1) * limit)
			.limit(limit)
			.lean<ReturnRequestLean[]>(),
		ReturnRequest.countDocuments(filter),
	]);
	return { items: docs.map(summariseReturnRequest), total, page, limit };
}
