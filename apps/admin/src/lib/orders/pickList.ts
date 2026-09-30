/**
 * Pick list + packing-slip helpers (pure — unit-tested).
 *
 * The pick list aggregates every line of the selected orders by SKU
 * (product + variant) so the packer walks the shelves once.
 */

export interface PrintableOrderLine {
	_id?: unknown;
	productId: unknown;
	variantId: unknown;
	productName: string;
	variantSummary?: string;
	gradeLabel?: string;
	quantity: number;
	serials?: string[];
}

export interface PrintableOrder {
	orderNumber: string;
	items: PrintableOrderLine[];
}

export interface PickListRow {
	key: string;
	productName: string;
	variantSummary: string;
	gradeLabel: string;
	quantity: number;
	orderNumbers: string[];
}

export function aggregatePickList(orders: readonly PrintableOrder[]): PickListRow[] {
	const rows = new Map<string, PickListRow>();
	for (const order of orders) {
		for (const line of order.items ?? []) {
			const key = `${String(line.productId)}:${String(line.variantId)}`;
			const row = rows.get(key) ?? {
				key,
				productName: line.productName,
				variantSummary: line.variantSummary ?? "",
				gradeLabel: line.gradeLabel ?? "",
				quantity: 0,
				orderNumbers: [],
			};
			row.quantity += Math.max(0, line.quantity || 0);
			if (!row.orderNumbers.includes(order.orderNumber)) {
				row.orderNumbers.push(order.orderNumber);
			}
			rows.set(key, row);
		}
	}
	return [...rows.values()].sort((a, b) => a.productName.localeCompare(b.productName) || a.variantSummary.localeCompare(b.variantSummary));
}

/**
 * One serial slot per unit: captured serials first, blanks (`null`) for the
 * rest so the packer can write IMEIs on the slip.
 */
export function serialSlots(line: Pick<PrintableOrderLine, "quantity" | "serials">): Array<string | null> {
	const quantity = Math.max(0, line.quantity || 0);
	const captured = (line.serials ?? []).filter((serial) => serial.trim().length > 0);
	return Array.from({ length: quantity }, (_, index) => captured[index] ?? null);
}

/** Cash the courier must collect: COD total minus money already received (never negative). */
export function codAmountToCollect(order: { payment: string; totals?: { totalRupees?: number }; payments?: ReadonlyArray<{ amount?: number }> }): number {
	if (order.payment !== "cod") {
		return 0;
	}
	const total = order.totals?.totalRupees ?? 0;
	const received = (order.payments ?? []).reduce((sum, payment) => sum + Math.max(0, payment.amount ?? 0), 0);
	return Math.max(0, total - received);
}

/** Parse `?ids=a,b,c` into a deduped, validated, capped list (preserves order). */
export function parsePrintIds(raw: string | string[] | undefined, isValidId: (id: string) => boolean, limit: number): string[] {
	const joined = Array.isArray(raw) ? raw.join(",") : (raw ?? "");
	const ids: string[] = [];
	for (const part of joined.split(",")) {
		const id = part.trim();
		if (id && isValidId(id) && !ids.includes(id)) {
			ids.push(id);
		}
		if (ids.length >= limit) break;
	}
	return ids;
}
