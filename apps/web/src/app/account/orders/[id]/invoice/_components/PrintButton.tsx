"use client";

import { Printer } from "lucide-react";

export function PrintButton() {
	return (
		<button
			type="button"
			onClick={() => window.print()}
			className="tap inline-flex items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--color-ink-900)] px-3 py-2 text-[12.5px] font-semibold text-[var(--color-on-dark)] hover:bg-[var(--color-ink-800)]"
		>
			<Printer size={13} />
			Print / save as PDF
		</button>
	);
}
