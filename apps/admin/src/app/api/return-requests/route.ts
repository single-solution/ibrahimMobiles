import { handleMongoError } from "@store/db";
import { ok } from "@store/shared";

import { readListOptions } from "@/lib/api/listOptions";
import { requireSession } from "@/lib/api/requireSession";
import { loadReturnRequestPage } from "@/lib/returns/returnRequestList";

/** Returns queue — `?status=open|<status>&type=<type>&query=<order / customer>&page&limit`. */
export async function GET(request: Request) {
	const { response } = await requireSession("returns_view");
	if (response) {
		return response;
	}
	try {
		const { page, limit, search } = readListOptions(request);
		const url = new URL(request.url);
		return ok(await loadReturnRequestPage({ status: url.searchParams.get("status"), type: url.searchParams.get("type"), search, page, limit }));
	} catch (error) {
		return handleMongoError(error);
	}
}
