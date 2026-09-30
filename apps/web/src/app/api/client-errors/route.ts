/**
 * POST /api/client-errors — browser error reports from `ClientErrorReporter`
 * and the error boundaries (see `@store/shared` clientErrors.ts).
 *
 * Same-origin + per-IP rate limit + 16 KB body cap; the payload is re-sanitised
 * here and logged as one pino warn line. No DB writes. Always 204 on success.
 */
import { CLIENT_ERROR_MAX_BODY_BYTES, DECIMAL_RADIX, MS_PER_MINUTE, badRequest, logger, noContent, payloadTooLarge, requestIdFrom, sanitizeClientErrorReport } from "@store/shared";

import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { enforceSameOrigin } from "@/lib/api/sameOrigin";

export const dynamic = "force-dynamic";

const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 10 * MS_PER_MINUTE;
const MAX_UA_LENGTH = 300;

export async function POST(request: Request): Promise<Response> {
	const crossOrigin = enforceSameOrigin(request);
	if (crossOrigin) {
		return crossOrigin;
	}
	const limited = await enforcePublicRateLimit(request, { scope: "client-errors:web", max: RATE_LIMIT_MAX, windowMs: RATE_LIMIT_WINDOW_MS });
	if (limited) {
		return limited;
	}

	const declared = Number.parseInt(request.headers.get("content-length") ?? "", DECIMAL_RADIX);
	if (Number.isFinite(declared) && declared > CLIENT_ERROR_MAX_BODY_BYTES) {
		return payloadTooLarge("Report too large.");
	}
	let payload: unknown;
	try {
		const text = await request.text();
		if (text.length > CLIENT_ERROR_MAX_BODY_BYTES) {
			return payloadTooLarge("Report too large.");
		}
		payload = JSON.parse(text);
	} catch {
		return badRequest("Invalid JSON body.");
	}
	const report = sanitizeClientErrorReport(payload);
	if (!report) {
		return badRequest("Invalid report.");
	}

	const { path, ...clientError } = report;
	logger.warn(
		{
			app: "web",
			requestId: requestIdFrom(request.headers),
			clientError,
			ua: request.headers.get("user-agent")?.slice(0, MAX_UA_LENGTH),
			path,
		},
		"client error",
	);
	return noContent();
}
