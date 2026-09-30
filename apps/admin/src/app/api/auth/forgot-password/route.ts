import { after, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB, User, getIntegrationSettings } from "@store/db";
import {
	logger,
	maskEmail,
	checkRateLimit,
	getClientIp,
	PASSWORD_RESET_RATE_LIMIT_ATTEMPTS,
	LOGIN_RATE_LIMIT_WINDOW_MS,
	parseAbsoluteBaseUrl,
	parseBody,
	badRequest,
} from "@store/shared";
import { sendOutboundEmail } from "@store/shared/server";

import { recordAuthActivity } from "@/lib/services/activityLog";

const FORGOT_PASSWORD_RATE_LIMIT_SCOPE = "admin:forgot-password";
const TOKEN_BYTES = 32;
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const TOKEN_EXPIRY_MS = 60 * MS_PER_MINUTE;
/**
 * Every accepted request answers after at least this long, whether or not the
 * account exists — the lookup, token write and SMTP send all run in `after()`,
 * so response timing can't enumerate admin emails.
 */
const MIN_RESPONSE_MS = 800;
const GENERIC_MESSAGE = "If an account exists, a reset link has been sent.";

interface ForgotPasswordBody {
	email?: unknown;
}

/** Absolute admin origin for the emailed link — `null` when unset / invalid (never a relative link). */
async function resolveAdminBaseUrl(): Promise<string | null> {
	const integration = await getIntegrationSettings();
	return parseAbsoluteBaseUrl(integration.adminSiteUrl) ?? parseAbsoluteBaseUrl(process.env.ADMIN_SITE_URL) ?? parseAbsoluteBaseUrl(process.env.AUTH_URL);
}

async function waitUntilElapsed(startedAt: number, minimumMs: number): Promise<void> {
	const remaining = minimumMs - (Date.now() - startedAt);
	if (remaining > 0) {
		await new Promise((resolve) => setTimeout(resolve, remaining));
	}
}

async function issueResetLink(normalizedEmail: string, ip: string): Promise<void> {
	try {
		await connectDB();
		const user = await User.findOne({ email: normalizedEmail, isActive: true });
		if (!user) {
			logger.info({ emailMasked: maskEmail(normalizedEmail) }, "Forgot password requested for non-existent or inactive user");
			return;
		}

		const adminBase = await resolveAdminBaseUrl();
		if (!adminBase) {
			logger.error({ userId: String(user.id) }, "Password reset not sent: set ADMIN_SITE_URL / AUTH_URL (or Integrations → Admin site URL) to an absolute URL");
			return;
		}

		const rawToken = crypto.randomBytes(TOKEN_BYTES).toString("hex");
		user.resetPasswordToken = crypto.createHash("sha256").update(rawToken).digest("hex");
		user.resetPasswordExpiresAt = new Date(Date.now() + TOKEN_EXPIRY_MS);
		await user.save();

		const resetUrl = `${adminBase}/login/reset-password?token=${rawToken}`;
		const emailSent = await sendOutboundEmail({
			to: user.email,
			subject: "Reset your admin password",
			text: ["Use the link below to reset your admin password.", "This link expires in 1 hour.", "", resetUrl, "", "If you did not request this, you can ignore this email."].join(
				"\n",
			),
		});

		if (!emailSent) {
			logger.warn({ userId: String(user.id) }, "Password reset token saved but SMTP is not configured");
		} else {
			logger.info({ userId: String(user.id) }, "Password reset email sent");
		}
		await recordAuthActivity({
			user: { id: String(user._id), name: user.name, role: user.role, isSuperAdmin: user.isSuperAdmin },
			action: "password_reset_requested",
			detail: `${emailSent ? "Reset link emailed" : "Reset link not emailed (SMTP not configured)"} · IP ${ip}`,
		});
	} catch (error) {
		logger.error({ error, emailMasked: maskEmail(normalizedEmail) }, "Forgot password processing failed");
	}
}

export async function POST(request: Request) {
	const startedAt = Date.now();

	// Coarse per-IP limit before touching the body; the per-email limit below
	// stays the precise one.
	const ipLimit = await checkRateLimit({
		scope: `${FORGOT_PASSWORD_RATE_LIMIT_SCOPE}:ip`,
		key: getClientIp(request),
		max: PASSWORD_RESET_RATE_LIMIT_ATTEMPTS * 4,
		windowMs: LOGIN_RATE_LIMIT_WINDOW_MS,
	});
	if (!ipLimit.isAllowed) {
		return NextResponse.json(
			{ error: "Too many requests. Please try again later." },
			{ status: 429, headers: { "Retry-After": String(Math.ceil(ipLimit.retryAfterMs / MS_PER_SECOND)) } },
		);
	}

	const parsed = await parseBody<ForgotPasswordBody>(request);
	if (parsed instanceof Response) {
		return parsed;
	}

	const { email } = parsed;

	if (!email || typeof email !== "string") {
		return badRequest("A valid email address is required.");
	}

	const normalizedEmail = email.toLowerCase().trim();

	const ip = getClientIp(request);
	const rateLimitKey = `${ip}:${normalizedEmail}`;
	const rateLimit = await checkRateLimit({
		scope: FORGOT_PASSWORD_RATE_LIMIT_SCOPE,
		key: rateLimitKey,
		max: PASSWORD_RESET_RATE_LIMIT_ATTEMPTS,
		windowMs: LOGIN_RATE_LIMIT_WINDOW_MS,
	});

	if (!rateLimit.isAllowed) {
		logger.warn({ ip, emailMasked: maskEmail(normalizedEmail), retryAfterMs: rateLimit.retryAfterMs }, "Admin forgot password rate limit exceeded");
		return NextResponse.json(
			{ error: "Too many requests. Please try again later." },
			{ status: 429, headers: { "Retry-After": String(Math.ceil(rateLimit.retryAfterMs / MS_PER_SECOND)) } },
		);
	}

	// Lookup, token write and email happen after the response; the response
	// itself is identical and padded to a fixed minimum for every email.
	after(() => issueResetLink(normalizedEmail, ip));
	await waitUntilElapsed(startedAt, MIN_RESPONSE_MS);
	return NextResponse.json({ message: GENERIC_MESSAGE }, { status: 200 });
}
