import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import { SignIn } from "@/app/account/_components/SignIn";

export const metadata: Metadata = {
	title: "Sign in",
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
		const requestedNext = searchParams?.next;
		const safeNext =
			requestedNext &&
			requestedNext.startsWith("/") &&
			!requestedNext.startsWith("//") &&
			!requestedNext.startsWith("/account/sign-in") &&
			!requestedNext.startsWith("/account/sign-out")
				? requestedNext
				: "/account";
		redirect(safeNext);
	}

	return (
		<Suspense fallback={null}>
			<SignIn />
		</Suspense>
	);
}
