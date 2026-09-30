import { SalesWorkspaceSkeleton } from "@/components/loading/SalesWorkspaceSkeleton";
import { adminWorkspacePageClass } from "@/components/shared/workspaceUi";
import { SkeletonScreen } from "@/components/ui/Skeleton";

export default function ReturnsLoading() {
	return (
		<SkeletonScreen label="Loading returns">
			<div className={adminWorkspacePageClass}>
				<section className="flex min-h-0 flex-1 flex-col">
					<SalesWorkspaceSkeleton />
				</section>
			</div>
		</SkeletonScreen>
	);
}
