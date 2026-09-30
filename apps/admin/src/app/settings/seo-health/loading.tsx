import { Skeleton, SkeletonScreen } from "@/components/ui/Skeleton";
import { adminDefaultPageClass } from "@/components/shared/workspaceUi";

export default function SeoHealthLoading() {
	return (
		<SkeletonScreen label="Loading SEO health">
			<div className={adminDefaultPageClass}>
				<div className="mx-auto max-w-[1100px] space-y-3">
					<Skeleton shape="text" className="h-6 w-56" />
					<Skeleton className="h-24 w-full" />
					{Array.from({ length: 6 }).map((_, index) => (
						<Skeleton key={index} className="h-16 w-full" />
					))}
				</div>
			</div>
		</SkeletonScreen>
	);
}
