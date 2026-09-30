/**
 * POST /api/client-errors — browser error reports from `ClientErrorReporter`
 * and the error boundaries (see `@store/shared` clientErrors.ts).
 *
 * Deliberately NOT behind `requireSession`: errors on /login (or after the
 * session expires) must still be reported. The proxy matcher already skips
 * `/api`. Guarded instead by the admin same-origin check, a per-IP rate limit
 * and a 16 KB body cap; logged as one pino warn line, no DB writes, 204.
 */
import {
	CLIENT_ERROR_MAX_BODY_BYTES,
	DECIMAL_RADIX,
	MS_PER_MINUTE,
	badRequest,
	checkRateLimit,
	forbidden,
	getClientIp,
	logger,
	noContent,
	payloadTooLarge,
	requestIdFrom,
	sanitizeClientErrorReport,
	tooManyRequests,
} from "@store/shared";

import { isSameOriginRequest } from "@/lib/api/requireSession";

export const dynamic = "force-dynamic";

const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 10 * MS_PER_MINUTE;
const MAX_UA_LENGTH = 300;

export async function POST(request: Request): Promise<Response> {
	if (!isSameOriginRequest(request.headers)) {
		return forbidden("Cross-origin request rejected.");
	}
	const { isAllowed, retryAfterMs } = await checkRateLimit({
		scope: "client-errors:admin",
		key: getClientIp(request),
		max: RATE_LIMIT_MAX,
		windowMs: RATE_LIMIT_WINDOW_MS,
	});
	if (!isAllowed) {
		return tooManyRequests(retryAfterMs);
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
			app: "admin",
			requestId: requestIdFrom(request.headers),
			clientError,
			ua: request.headers.get("user-agent")?.slice(0, MAX_UA_LENGTH),
			path,
		},
		"client error",
	);
	return noContent();
}
