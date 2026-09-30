/**
 * Next.js boot hook for the admin app.
 *
 * `register()` runs once when the Node server starts (and exactly once per
 * worker, dev or prod). We use it for two things:
 *
 *   1. Fail-fast env validation — a missing `AUTH_SECRET` or malformed
 *      `MONGODB_URI` crashes the process before a single request lands.
 *   2. MongoDB connection pre-warm — the Atlas TLS handshake + auth costs
 *      ~10–15s on a cold connection. Doing it at boot moves that latency
 *      out of the first user request's critical path.

 */
import type { Instrumentation } from "next";

export async function register(): Promise<void> {
	if (process.env.NEXT_RUNTIME !== "nodejs") {
		return;
	}
	const [server, db] = await Promise.all([import("@store/shared/server"), import("@store/db")]);
	const { configureDevDnsResolvers } = await import("@store/shared/devDns");
	configureDevDnsResolvers();
	server.assertServerEnv({ appName: "admin" });

	// Share rate-limit counters across instances through MongoDB when no Redis
	// REST store is configured (see `@store/shared` rateLimit.ts).
	const { setRateLimitStore } = await import("@store/shared");
	setRateLimitStore(db.createMongoRateLimitStore());

	void db.connectDB().catch(() => {
		// Logged inside connectDB itself; swallow here so a transient boot blip
		// doesn't unhandled-reject the worker.
	});
}

/** Error-monitoring hook: uncaught server errors as structured pino JSON (see storefront). */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
	if (process.env.NEXT_RUNTIME !== "nodejs") {
		return;
	}
	try {
		const { logger, requestIdFrom } = await import("@store/shared");
		const err = error instanceof Error ? error : new Error(String(error));
		const digest = typeof (error as { digest?: unknown })?.digest === "string" ? (error as { digest: string }).digest : undefined;
		logger.error(
			{
				requestId: requestIdFrom(request.headers),
				path: request.path,
				method: request.method,
				digest,
				routePath: context.routePath,
				routeType: context.routeType,
				error: { name: err.name, message: err.message, stack: err.stack },
			},
			"Unhandled request error",
		);
	} catch {
		// Never let the error hook itself throw.
	}
};
