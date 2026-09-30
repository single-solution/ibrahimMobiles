import Link from "next/link";

import { policyPath } from "@store/shared";

const LINK_CLASS = "link-underline font-medium text-[var(--color-accent-700)] hover:text-[var(--color-accent-800)]";

/**
 * Agreement line under "Place order". Links open the policy pages in a new
 * tab so the half-filled checkout form is never lost.
 */
export function CheckoutPolicyNotice() {
	return (
		<p className="text-center text-[12px] leading-snug text-[var(--color-ink-600)] md:text-[12.5px]">
			By placing this order you agree to our{" "}
			<Link href={policyPath("terms")} target="_blank" rel="noopener" prefetch={false} className={LINK_CLASS}>
				terms
			</Link>
			,{" "}
			<Link href={policyPath("returns")} target="_blank" rel="noopener" prefetch={false} className={LINK_CLASS}>
				returns policy
			</Link>{" "}
			and{" "}
			<Link href={policyPath("privacy")} target="_blank" rel="noopener" prefetch={false} className={LINK_CLASS}>
				privacy policy
			</Link>
			.
		</p>
	);
}
