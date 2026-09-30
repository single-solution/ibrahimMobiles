import { ShopHealthCard } from "@/app/_components/dashboard/ShopHealthCard";
import { loadShopHealthCached } from "@/lib/cached";

export async function ShopHealthSection() {
	const summary = await loadShopHealthCached();
	return <ShopHealthCard summary={summary} />;
}
