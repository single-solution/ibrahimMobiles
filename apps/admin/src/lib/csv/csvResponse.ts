/**
 * Streamed CSV download responses for admin export route handlers.
 *
 * Rows are pulled from an async generator one chunk at a time (backpressure
 * via `ReadableStream.pull`), so exporting thousands of orders never builds
 * the whole file in memory. Always `no-store` + `attachment`.
 */
import { CSV_BOM, logger } from "@store/shared";

import { toStoreDateKey } from "@/lib/server/dashboardDateBounds";

/** `orders-2026-09-30.csv` (store-calendar date). */
export function csvFilename(prefix: string, now: Date = new Date()): string {
	const safe = prefix.replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
	return `${safe}-${toStoreDateKey(now)}.csv`;
}

export function streamCsvResponse(filename: string, chunks: AsyncIterable<string>): Response {
	const encoder = new TextEncoder();
	const iterator = chunks[Symbol.asyncIterator]();
	let sentBom = false;
	const stream = new ReadableStream<Uint8Array>({
		async pull(controller) {
			try {
				if (!sentBom) {
					sentBom = true;
					// BOM so spreadsheet apps read UTF-8 names correctly.
					controller.enqueue(encoder.encode(CSV_BOM));
					return;
				}
				const { value, done } = await iterator.next();
				if (done) {
					controller.close();
					return;
				}
				controller.enqueue(encoder.encode(value));
			} catch (error) {
				logger.error({ error, filename }, "csv-export: stream failed");
				controller.error(error);
			}
		},
		async cancel() {
			await iterator.return?.(undefined);
		},
	});
	return new Response(stream, {
		status: 200,
		headers: {
			"Content-Type": "text/csv; charset=utf-8",
			"Content-Disposition": `attachment; filename="${filename}"`,
			"Cache-Control": "no-store",
			"X-Content-Type-Options": "nosniff",
		},
	});
}

/** A whole (small) CSV document as a download — used for the import template. */
export function csvDownloadResponse(filename: string, body: string): Response {
	return new Response(`${CSV_BOM}${body}`, {
		status: 200,
		headers: {
			"Content-Type": "text/csv; charset=utf-8",
			"Content-Disposition": `attachment; filename="${filename}"`,
			"Cache-Control": "no-store",
			"X-Content-Type-Options": "nosniff",
		},
	});
}
