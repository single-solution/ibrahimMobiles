/**
 * Seed `counters.orderNumber:<year>` from the highest numeric order-number
 * suffix per year so the counter-based generator never reissues a number.
 * Idempotent (`$max`). Shared by migrate-order-indexes.mjs and sync-indexes.mjs.
 *
 * Prefix rule matches packages/db/src/orderNumber.ts (`ORDER_NUMBER_PREFIX`, default IM).
 */
export function resolveOrderNumberPrefix() {
	const configuredPrefix = process.env.ORDER_NUMBER_PREFIX?.trim().toUpperCase();
	return configuredPrefix && /^[A-Z0-9]{1,8}$/.test(configuredPrefix) ? configuredPrefix : "IM";
}

export async function seedOrderNumberCounters(db, { dryRun, log = console.log }) {
	const prefix = resolveOrderNumberPrefix();
	const pattern = new RegExp(`^${prefix}-(\\d{4})-(\\d+)$`);
	const orders = db.collection("orders");
	const counters = db.collection("counters");
	const maxByYear = new Map();
	for await (const row of orders.find({ orderNumber: { $regex: `^${prefix}-\\d{4}-` } }, { projection: { orderNumber: 1 } })) {
		const match = pattern.exec(row.orderNumber ?? "");
		if (!match) {
			continue;
		}
		const year = match[1];
		const sequence = Number.parseInt(match[2], 10);
		if (Number.isFinite(sequence) && sequence > (maxByYear.get(year) ?? 0)) {
			maxByYear.set(year, sequence);
		}
	}
	for (const [year, maxSequence] of [...maxByYear.entries()].sort()) {
		const id = `orderNumber:${year}`;
		log(`${dryRun ? "[dry-run] would seed" : "~ seeding"} counters.${id} >= ${maxSequence}`);
		if (!dryRun) {
			await counters.updateOne({ _id: id }, { $max: { seq: maxSequence } }, { upsert: true });
		}
	}
	return maxByYear.size;
}
