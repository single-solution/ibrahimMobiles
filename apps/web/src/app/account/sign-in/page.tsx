import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { safeRedirectPath } from "@store/shared";

import { auth } from "@/lib/auth";
import { SignIn } from "@/app/account/_components/SignIn";

export const metadata: Metadata = {
	title: "Sign in",
	// Private / per-session page — keep out of search results.
	robots: { index: false, follow: false },
	description: "Sign in with a one-time code sent to your phone.",
};

export const dynamic = "force-dynamic";

interface SignInPageProps {
	searchParams?: Promise<{ next?: string }>;
}

export default async function SignInPage(props: SignInPageProps) {
	const session = await auth();
	if (session?.user && session.user.role === "customer" && session.user.customerId) {
		const searchParams = props.searchParams ? await props.searchParams : {};
		const safeNext = safeRedirectPath(searchParams?.next, "/account", {
			disallowPrefixes: ["/account/sign-in", "/account/sign-out"],
		});
		redirect(safeNext);
	}

	return (
		<Suspense fallback={null}>
			<SignIn />
		</Suspense>
	);
}
