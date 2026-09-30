import type { Metadata } from "next";

import AboutPageContent from "@/app/_components/about/AboutPageContent";
import { getStoreSettingsCached } from "@/lib/core/cached";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
	const { siteName } = await getStoreSettingsCached();
	return {
		title: `About ${siteName}`,
		description: `How we grade, how we sell, and where to find ${siteName}.`,
		alternates: { canonical: "/about" },
	};
}

export default function AboutPage() {
	return <AboutPageContent />;
}
