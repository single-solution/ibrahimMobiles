/**
 * End-to-end test OTP "delivery": stores the latest code per phone in the
 * `e2e_otp_captures` collection so the Playwright suite (`e2e/`) can read it
 * and complete the real WhatsApp-OTP sign-in flow — without a gateway and
 * without the console provider (which refuses to run under `next start`).
 *
 * It can only ever be selected when EVERY guard below holds, so it cannot be
 * switched on in a real deployment by accident or by a single env var:
 *
 *   1. `OTP_PROVIDER=e2e-capture` (explicit opt-in; never auto-selected), and
 *   2. `E2E_TEST_MODE=1`, and
 *   3. `MONGODB_URI` points at a loopback host (the suite's in-memory replica
 *      set) — never Atlas / a managed cluster, and
 *   4. no real Connectivity.pk gateway is configured (env or Admin → Settings →
 *      Integrations), and
 *   5. not a Vercel production deployment.
 *
 * Any failed guard throws, so OTP issuing fails closed (`delivery-failed`)
 * instead of silently capturing codes. See docs/setup.md → "E2E tests".
 */

import mongoose from "mongoose";

import { connectDB } from "@store/db";
import type { IntegrationSettingsValues } from "@store/shared";
import { resolveConnectivityPkConfig } from "@store/shared/server";

import type { OtpProvider } from "@/lib/otp/provider";

export const E2E_OTP_PROVIDER_ID = "e2e-capture";
/** Collection the suite reads (`e2e/support/db.ts`). */
export const E2E_OTP_CAPTURE_COLLECTION = "e2e_otp_captures";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** Every host in a `mongodb://` URI (seed list) is loopback; `mongodb+srv` never is. */
function isLoopbackMongoUri(uri: string | undefined): boolean {
	if (!uri || !uri.startsWith("mongodb://")) {
		return false;
	}
	const authority = uri.slice("mongodb://".length).split("/")[0] ?? "";
	const hostList = authority.includes("@") ? authority.slice(authority.lastIndexOf("@") + 1) : authority;
	const hosts = hostList
		.split(",")
		.map((entry) => entry.trim().replace(/:\d+$/, "").toLowerCase())
		.filter(Boolean);
	return hosts.length > 0 && hosts.every((host) => LOOPBACK_HOSTS.has(host));
}

/** Why the capture provider may not run here, or `null` when every guard passes. */
export function e2eOtpCaptureRefusal(settings: IntegrationSettingsValues): string | null {
	if ((process.env.OTP_PROVIDER ?? "").toLowerCase() !== E2E_OTP_PROVIDER_ID) {
		return "OTP_PROVIDER is not e2e-capture";
	}
	if (process.env.E2E_TEST_MODE !== "1") {
		return "E2E_TEST_MODE is not 1";
	}
	if (!isLoopbackMongoUri(process.env.MONGODB_URI)) {
		return "MONGODB_URI is not a loopback test database";
	}
	if (process.env.VERCEL_ENV === "production") {
		return "running in a Vercel production deployment";
	}
	if (resolveConnectivityPkConfig(settings)) {
		return "a real Connectivity.pk gateway is configured";
	}
	return null;
}

export function createE2eCaptureOtpProvider(settings: IntegrationSettingsValues): OtpProvider {
	const refusal = e2eOtpCaptureRefusal(settings);
	if (refusal) {
		throw new Error(`E2E OTP capture provider refused: ${refusal}.`);
	}
	return {
		id: E2E_OTP_PROVIDER_ID,
		async send({ phoneFingerprint, code }) {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) {
				throw new Error("E2E OTP capture: no database connection.");
			}
			await db.collection(E2E_OTP_CAPTURE_COLLECTION).updateOne({ phoneFingerprint }, { $set: { phoneFingerprint, code, capturedAt: new Date() } }, { upsert: true });
		},
	};
}
