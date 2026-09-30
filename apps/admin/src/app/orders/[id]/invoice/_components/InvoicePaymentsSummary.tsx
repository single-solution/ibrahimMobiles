import { buildInvoiceMoneyRows } from "@store/shared";

interface InvoicePaymentsSummaryProps {
	totalRupees: number;
	payments?: ReadonlyArray<{ amount: number; method?: string; recordedAt?: Date | string }> | null;
	refunds?: ReadonlyArray<{ amount: number; method?: string; recordedAt?: Date | string }> | null;
	isCashOnDelivery?: boolean;
}

/** Payments received / refunds issued block under the invoice totals. Renders nothing when no money has been recorded. */
export function InvoicePaymentsSummary(props: InvoicePaymentsSummaryProps) {
	const rows = buildInvoiceMoneyRows(props);
	if (rows.length === 0) {
		return null;
	}
	return (
		<div className="mt-6 flex justify-end">
			<div className="w-72 space-y-1.5 border-t border-print-200 pt-3 text-sm text-print-800">
				<p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-print-500">Payments</p>
				{rows.map((row, index) => (
					<div key={`${row.kind}-${index}`} className={row.kind === "balance" || row.kind === "net" ? "flex justify-between font-semibold text-print-900" : "flex justify-between"}>
						<span className={row.kind === "balance" || row.kind === "net" ? undefined : "text-print-500"}>{row.label}</span>
						<span>{row.value}</span>
					</div>
				))}
			</div>
		</div>
	);
}
