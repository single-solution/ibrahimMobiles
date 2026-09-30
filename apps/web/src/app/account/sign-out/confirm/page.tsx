import type { Metadata } from "next";
import Link from "next/link";

import { safeRedirectPath } from "@store/shared";

import { STOREFRONT_SHELL_CLASS } from "@/lib/layout/storefrontShell";

import { SignOutForm } from "@/app/account/_components/SignOutButton";

export const metadata: Metadata = {
	title: "Sign out",
	robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

interface ConfirmSignOutPageProps {
	searchParams: Promise<{ to?: string }>;
}

/** Reached from a GET to `/account/sign-out` with a live session — signing out needs this POST. */
export default async function ConfirmSignOutPage({ searchParams }: ConfirmSignOutPageProps) {
	const { to } = await searchParams;
	const target = safeRedirectPath(to, "/", { disallowPrefixes: ["/account/sign-out"] });
	return (
		<div className={`${STOREFRONT_SHELL_CLASS} flex flex-1 items-center justify-center py-16`}>
			<div className="w-full max-w-sm rounded-[var(--radius-xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-6 text-center shadow-[var(--shadow-sm)]">
				<h1 className="text-xl font-semibold text-[var(--color-ink-900)]">Sign out?</h1>
				<p className="mt-2 text-[14px] text-[var(--color-ink-600)]">You&rsquo;ll need a new code on WhatsApp to sign back in.</p>
				<div className="mt-5 flex justify-center">
					<SignOutForm redirectTo={target} />
				</div>
				<Link href="/account" className="mt-4 inline-block text-[13px] font-medium text-[var(--color-accent-700)] hover:underline">
					Stay signed in
				</Link>
			</div>
		</div>
	);
}
