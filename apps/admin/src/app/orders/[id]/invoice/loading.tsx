import { Skeleton, SkeletonScreen } from "@/components/ui/Skeleton";

export default function InvoiceLoading() {
	return (
		<SkeletonScreen label="Loading invoice">
			<div className="mx-auto max-w-3xl space-y-6 p-8">
				<div className="flex items-start justify-between border-b border-[var(--color-ink-100)] pb-4">
					<div className="space-y-2">
						<Skeleton shape="text" className="h-7 w-32" />
						<Skeleton shape="text" className="h-3 w-24" />
					</div>
					<div className="space-y-2">
						<Skeleton shape="text" className="h-5 w-36" />
						<Skeleton shape="text" className="h-3 w-28" />
					</div>
				</div>
				{Array.from({ length: 4 }).map((_, index) => (
					<Skeleton key={index} shape="text" className="h-10 w-full" />
				))}
			</div>
		</SkeletonScreen>
	);
}
