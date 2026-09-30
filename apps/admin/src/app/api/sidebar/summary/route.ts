import { requireSession } from "@/lib/api/requireSession";
import { loadSidebarSummaryCached } from "@/lib/cached";
import { loadSidebarWatermarks } from "@/lib/server/sidebarWatermarks";
import { handleMongoError } from "@store/db";
import { ok } from "@store/shared";

export const dynamic = "force-dynamic";

export async function GET() {
	const { actor, response } = await requireSession(undefined, { allowPendingTwoFactor: true });
	if (response) {
		return response;
	}

	try {
		const { ordersSinceMs, customersSinceMs } = await loadSidebarWatermarks(actor.id);
		const summary = await loadSidebarSummaryCached(actor.id, ordersSinceMs, customersSinceMs);
		return ok(summary);
	} catch (error) {
		return handleMongoError(error);
	}
}
