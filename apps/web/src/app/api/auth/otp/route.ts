/**
 * Issue (create) an OTP for customer sign-in.
 *
 * POST /api/auth/otp  { phoneNumber }
 *
 * - 1 minute cooldown per attempt.
 * - Max 5 attempts total per hour per phone.
 * - Max 5 requests per 15 minutes per client IP (shared rate-limit store).
 * - Store-wide hourly delivery cap (see `issueCode`).
 * - Only mobile numbers of the store country (`STORE_COUNTRY`, PK by default) are accepted.
 * - Always returns 200 { phoneTail, expiresAt } for valid phones.
 */

import { badRequest, isStoreMobileNumber, ok, parseBody, phoneFingerprint, serverError, SHORT_BURST_WINDOW_MS, tooManyRequests } from "@store/shared";
import { enforcePublicRateLimit } from "@/lib/api/publicRateLimit";
import { issueCode } from "@/lib/otp/service";

export const dynamic = "force-dynamic";

const INVALID_PHONE_MESSAGE = "Please enter a valid phone number.";
/** OTP requests allowed per client IP inside `SHORT_BURST_WINDOW_MS`. */
const OTP_SEND_MAX_PER_IP = 5;

interface IssueOtpBody {
	phoneNumber?: unknown;
}

export async function POST(request: Request) {
	const limited = await enforcePublicRateLimit(request, {
		scope: "otp:send-ip",
		max: OTP_SEND_MAX_PER_IP,
		windowMs: SHORT_BURST_WINDOW_MS,
	});
	if (limited) {
		return limited;
	}

	const parsed = await parseBody<IssueOtpBody>(request);
	if (parsed instanceof Response) {
		return parsed;
	}
	const phone = typeof parsed.phoneNumber === "string" ? parsed.phoneNumber.trim() : "";

	if (!phone || !phoneFingerprint(phone) || !isStoreMobileNumber(phone)) {
		return badRequest(INVALID_PHONE_MESSAGE);
	}

	const result = await issueCode({ phoneRaw: phone, purpose: "customer-signin" });

	if (result.ok) {
		return ok({
			phoneTail: result.phoneTail,
			expiresAt: result.expiresAt,
		});
	}

	if (result.error === "too-soon") {
		const seconds = Math.ceil(result.retryAfterMs / 1000);
		return tooManyRequests(result.retryAfterMs, `Please wait ${seconds}s before requesting another code.`);
	}

	if (result.error === "hourly-limit-reached") {
		const minutes = Math.ceil(result.retryAfterMs / 60_000);
		return tooManyRequests(result.retryAfterMs, `Maximum 5 OTP requests per hour reached for this number. Please try again in ${minutes} minutes.`);
	}

	if (result.error === "global-limit-reached") {
		return tooManyRequests(result.retryAfterMs, "Too many requests, please try again later.");
	}

	if (result.error === "delivery-failed") {
		return serverError("Could not send the verification code. Please try again in a moment.");
	}

	return badRequest(INVALID_PHONE_MESSAGE);
}
