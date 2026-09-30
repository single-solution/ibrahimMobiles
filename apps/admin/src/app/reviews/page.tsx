import { Suspense } from "react";

import { ListPageShell } from "@/components/shared/ListPageShell";
import { ListWorkspaceSkeleton } from "@/components/loading/ListWorkspaceSkeleton";
import { requirePagePermission } from "@/lib/server/requirePageSession";
import { loadAdminReviews } from "@/lib/reviews/reviewAdmin";

import { ReviewsModeration } from "./_components/ReviewsModeration";

export const dynamic = "force-dynamic";

export default async function AdminReviewsPage() {
	await requirePagePermission("review_manage", "/reviews");
	return (
		<ListPageShell>
			<Suspense fallback={<ListWorkspaceSkeleton />}>
				<ReviewsData />
			</Suspense>
		</ListPageShell>
	);
}

async function ReviewsData() {
	const initial = await loadAdminReviews({ status: "pending" });
	return <ReviewsModeration initial={initial} />;
}
