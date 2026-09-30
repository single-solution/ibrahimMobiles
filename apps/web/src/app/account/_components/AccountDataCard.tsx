import Link from "next/link";
import { ChevronRight, Download, Heart, ShieldCheck } from "lucide-react";

import { policyPath } from "@store/shared";

import { Card } from "@/components/ui/Card";

const ROW_CLASS = "tap flex items-center gap-3 px-4 py-3 text-[13px] font-semibold text-[var(--color-ink-800)] hover:bg-[var(--color-canvas-deep)]/60 md:px-5";

/** Wishlist + data-rights shortcuts on the account page. */
export function AccountDataCard() {
	return (
		<Card className="divide-y divide-[var(--color-ink-100)] overflow-hidden">
			<Link href="/account/wishlist" className={ROW_CLASS}>
				<Heart size={15} aria-hidden className="text-[var(--color-ink-500)]" />
				<span className="flex-1">Wishlist</span>
				<ChevronRight size={14} aria-hidden className="text-[var(--color-ink-400)]" />
			</Link>
			{/* Plain link (not <Link>): the route answers with a JSON attachment. */}
			<a href="/api/account/data-export" download className={ROW_CLASS}>
				<Download size={15} aria-hidden className="text-[var(--color-ink-500)]" />
				<span className="flex-1">
					Download my data
					<span className="block text-[11.5px] font-normal text-[var(--color-ink-500)]">Profile, addresses, orders, points, chats and reviews (JSON)</span>
				</span>
			</a>
			<Link href={policyPath("privacy")} className={ROW_CLASS}>
				<ShieldCheck size={15} aria-hidden className="text-[var(--color-ink-500)]" />
				<span className="flex-1">
					Privacy &amp; deleting your data
					<span className="block text-[11.5px] font-normal text-[var(--color-ink-500)]">Ask us to anonymise your account at any time</span>
				</span>
				<ChevronRight size={14} aria-hidden className="text-[var(--color-ink-400)]" />
			</Link>
		</Card>
	);
}
