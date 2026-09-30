import { Suspense } from "react";

import { ReturnsQueue } from "@/app/returns/_components/ReturnsQueue";
import { SalesWorkspaceSkeleton } from "@/components/loading/SalesWorkspaceSkeleton";
import { adminWorkspacePageClass } from "@/components/shared/workspaceUi";

import { loadReturnRequestPage } from "@/lib/returns/returnRequestList";
import { firstParam, type AdminPageSearchParams } from "@/lib/server/searchParams";
import { requirePagePermission } from "@/lib/server/requirePageSession";

export const dynamic = "force-dynamic";

export default async function AdminReturnsPage({ searchParams }: { searchParams: Promise<AdminPageSearchParams> }) {
	await requirePagePermission("returns_view", "/returns");
	const params = await searchParams;

	return (
		<div className={adminWorkspacePageClass}>
			<section className="flex min-h-0 flex-1 flex-col">
				<Suspense fallback={<SalesWorkspaceSkeleton />}>
					<ReturnsData params={params} />
				</Suspense>
			</section>
		</div>
	);
}

async function ReturnsData({ params }: { params: AdminPageSearchParams }) {
	const status = firstParam(params.status) || "open";
	const initial = await loadReturnRequestPage({ status, type: firstParam(params.type), search: firstParam(params.query) });
	return <ReturnsQueue initial={initial} />;
}
