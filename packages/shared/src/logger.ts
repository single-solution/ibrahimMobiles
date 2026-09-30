import pino from "pino";

const isProduction = process.env.NODE_ENV === "production";

/**
 * Keys whose values must never reach log storage. Each is redacted at the
 * top level and one level deep (`*.key`) — pino's wildcard only matches a
 * single segment. Phones/emails that *should* appear in a log line go
 * through `maskPhone` / `maskEmail` under a different key (`phoneMasked`).
 */
const SENSITIVE_KEYS = [
	"password",
	"passwordHash",
	"newPassword",
	"currentPassword",
	"otp",
	"codeHash",
	"phone",
	"phoneRaw",
	"phoneNumber",
	"token",
	"accessToken",
	"refreshToken",
	"idToken",
	"secret",
	"clientSecret",
	"apiKey",
	"authorization",
	"cookie",
	"cookies",
	"smtpPass",
	"awsSecretAccessKey",
	"secretAccessKey",
	"connectivityApiKey",
];

export const logger = pino({
	level: process.env.LOG_LEVEL ?? (isProduction ? "info" : "debug"),
	base: process.env.APP_NAME ? { app: process.env.APP_NAME } : undefined,
	redact: {
		paths: [
			...SENSITIVE_KEYS,
			...SENSITIVE_KEYS.map((key) => `*.${key}`),
			// Top-level only: `*.code` would also blank `error.code`
			// (ECONNREFUSED, E11000, …) which we need for debugging.
			"code",
			"credentials.code",
			"credentials.password",
			"user.password",
			"headers.authorization",
			"headers.cookie",
			'headers["set-cookie"]',
			"*.headers.authorization",
			"*.headers.cookie",
			"AUTH_SECRET",
			"MONGODB_URI",
		],
		censor: "[redacted]",
	},
	transport: isProduction
		? undefined
		: {
				target: "pino-pretty",
				options: {
					colorize: true,
					singleLine: true,
					translateTime: "SYS:HH:MM:ss",
					ignore: "pid,hostname",
				},
			},
});
