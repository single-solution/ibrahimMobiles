"use client";

import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";

/** Screen-only toolbar for the print views (hidden on paper via `no-print`). */
export function PrintToolbar({ title, count }: { title: string; count: number }) {
	return (
		<div className="no-print sticky top-0 z-10 mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-print-200 bg-white px-4 py-3">
			<div className="flex items-center gap-3">
				<Link href="/orders" className="inline-flex items-center gap-1 text-sm font-medium text-print-700 hover:text-print-900">
					<ArrowLeft size={14} aria-hidden /> Orders
				</Link>
				<p className="text-sm font-semibold text-print-900">
					{title} · {count}
				</p>
			</div>
			<button
				type="button"
				onClick={() => window.print()}
				className="inline-flex items-center gap-1.5 rounded-md bg-print-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-print-800"
			>
				<Printer size={14} aria-hidden /> Print
			</button>
		</div>
	);
}
