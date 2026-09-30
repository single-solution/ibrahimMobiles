import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { connectDB, StockAlert } from "@store/db";
import { isStockAlertToken, logger } from "@store/shared";

import { STOREFRONT_SHELL_CLASS } from "@/lib/layout/storefrontShell";

export const metadata: Metadata = {
	title: "Stop WhatsApp alerts",
	robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

interface UnsubscribePageProps {
	params: Promise<{ token: string }>;
	searchParams: Promise<{ done?: string }>;
}

/**
 * Two-step unsubscribe: GET only shows a confirm button (WhatsApp link
 * previews and scanners fetch URLs — a GET must never delete anything);
 * the POST server action removes every pending alert for that phone.
 */
async function stopAlerts(formData: FormData) {
	"use server";
	const token = formData.get("token");
	if (!isStockAlertToken(token)) {
		redirect("/");
	}
	try {
		await connectDB();
		const alert = await StockAlert.findOne({ token }).select({ phone: 1 }).lean<{ phone: string }>();
		if (alert?.phone) {
			await StockAlert.deleteMany({ phone: alert.phone, status: "pending" });
			await StockAlert.deleteOne({ token });
		}
	} catch (error) {
		logger.error({ error }, "stock alert unsubscribe failed");
	}
	redirect(`/alerts/unsubscribe/${encodeURIComponent(token)}?done=1`);
}

export default async function UnsubscribePage({ params, searchParams }: UnsubscribePageProps) {
	const [{ token }, { done }] = await Promise.all([params, searchParams]);
	const isValid = isStockAlertToken(token);
	return (
		<div className={`${STOREFRONT_SHELL_CLASS} flex flex-1 items-center justify-center py-16`}>
			<div className="w-full max-w-md rounded-[var(--radius-xl)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-6 text-center shadow-[var(--shadow-sm)]">
				<h1 className="text-xl font-semibold text-[var(--color-ink-900)]">{done ? "Alerts stopped" : "Stop stock & price alerts?"}</h1>
				<p className="mt-2 text-[14px] text-[var(--color-ink-600)]">
					{done
						? "We won't send any more back-in-stock or price-drop messages to this number."
						: isValid
							? "This removes every pending back-in-stock and price-drop WhatsApp alert for your number."
							: "This link is not valid."}
				</p>
				{!done && isValid ? (
					<form action={stopAlerts} className="mt-5">
						<input type="hidden" name="token" value={token} />
						<button
							type="submit"
							className="tap focus-ring inline-flex h-11 items-center justify-center rounded-full bg-[var(--color-ink-900)] px-6 text-[14px] font-semibold text-[var(--color-canvas)]"
						>
							Stop alerts
						</button>
					</form>
				) : null}
				<Link href="/" className="mt-4 inline-block text-[13px] font-medium text-[var(--color-accent-700)] hover:underline">
					Back to the store
				</Link>
			</div>
		</div>
	);
}
