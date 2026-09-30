import { SeoHealthCard } from "@/app/_components/dashboard/SeoHealthCard";
import { loadSeoHealthCached } from "@/lib/cached";

export async function SeoHealthSection() {
	const report = await loadSeoHealthCached().catch(() => null);
	if (!report) return null;
	return <SeoHealthCard report={report} />;
}
