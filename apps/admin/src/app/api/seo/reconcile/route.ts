import { NextResponse } from "next/server";
import { connectDB, reconcileAllSeoSurfaces } from "@store/db";
import { ok } from "@store/shared";
import { requireSession } from "@/lib/api/requireSession";
import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";

export async function POST(): Promise<NextResponse> {
	const { actor, response } = await requireSession("settings_update");
	if (response) {
		return response;
	}

	await connectDB();
	const result = await reconcileAllSeoSurfaces();
	bustAdminCaches([STOREFRONT_TAGS.catalog]);

	return ok({
		...result,
		actor: actor.id,
		timestamp: new Date().toISOString(),
	});
}
