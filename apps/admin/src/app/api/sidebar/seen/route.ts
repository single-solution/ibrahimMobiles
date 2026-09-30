import { requireSession } from "@/lib/api/requireSession";
import { isSidebarSeenSection, markSidebarSectionSeen } from "@/lib/server/sidebarWatermarks";
import { handleMongoError } from "@store/db";
import { badRequest, ok, parseBody } from "@store/shared";

export const dynamic = "force-dynamic";

/** `POST { section: "orders" | "customers" }` — the admin has seen that list; clears its sidebar badge. */
export async function POST(request: Request) {
	const { actor, response } = await requireSession(undefined, { allowPendingTwoFactor: true });
	if (response) {
		return response;
	}
	const body = await parseBody<{ section?: unknown }>(request);
	if (body instanceof Response) {
		return body;
	}
	if (!isSidebarSeenSection(body.section)) {
		return badRequest("Unknown section.");
	}
	try {
		await markSidebarSectionSeen(actor.id, body.section);
		return ok({ ok: true });
	} catch (error) {
		return handleMongoError(error);
	}
}
