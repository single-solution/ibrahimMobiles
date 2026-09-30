import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Time-based one-time passwords (RFC 6238, HMAC-SHA1, 6 digits, 30s step —
 * the parameters every authenticator app supports) and one-time recovery
 * codes. Node-only (`node:crypto`), exported from `@store/shared/server`.
 */

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accept the previous / next step too — tolerates ±30s clock drift. */
export const TOTP_DEFAULT_WINDOW = 1;
const TOTP_SECRET_BYTES = 20;
const MS_PER_SECOND = 1000;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
	let bits = 0;
	let value = 0;
	let output = "";
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) {
		output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
	}
	return output;
}

/** Decode RFC 4648 base32 (case-insensitive, spaces / padding ignored). Throws on invalid characters. */
export function base32Decode(input: string): Buffer {
	const cleaned = input.replace(/[\s=-]/g, "").toUpperCase();
	let bits = 0;
	let value = 0;
	const output: number[] = [];
	for (const char of cleaned) {
		const index = BASE32_ALPHABET.indexOf(char);
		if (index === -1) {
			throw new Error("Invalid base32 character");
		}
		value = (value << 5) | index;
		bits += 5;
		if (bits >= 8) {
			output.push((value >>> (bits - 8)) & 255);
			bits -= 8;
		}
	}
	return Buffer.from(output);
}

/** New random base32 secret (160 bits, RFC 4226 recommendation). */
export function generateTotpSecret(): string {
	return base32Encode(randomBytes(TOTP_SECRET_BYTES));
}

/** HOTP (RFC 4226) for one counter value. */
export function hotp(secret: Buffer, counter: number, digits = TOTP_DIGITS): string {
	const message = Buffer.alloc(8);
	message.writeBigUInt64BE(BigInt(counter));
	const digest = createHmac("sha1", secret).update(message).digest();
	const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
	const binary =
		(((digest[offset] ?? 0) & 0x7f) << 24) | (((digest[offset + 1] ?? 0) & 0xff) << 16) | (((digest[offset + 2] ?? 0) & 0xff) << 8) | ((digest[offset + 3] ?? 0) & 0xff);
	return String(binary % 10 ** digits).padStart(digits, "0");
}

export function totpStep(nowMs: number = Date.now(), stepSeconds = TOTP_STEP_SECONDS): number {
	return Math.floor(nowMs / MS_PER_SECOND / stepSeconds);
}

/** The code for `nowMs` (base32 secret). */
export function totpCode(secretBase32: string, nowMs: number = Date.now()): string {
	return hotp(base32Decode(secretBase32), totpStep(nowMs));
}

export interface VerifyTotpOptions {
	nowMs?: number;
	window?: number;
	/** Highest step already accepted for this secret — codes at or below it are rejected (replay). */
	lastUsedStep?: number | null;
}

function constantTimeEqual(a: string, b: string): boolean {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
}

/** Normalise user input: digits only (authenticator apps often show "123 456"). */
export function normalizeTotpInput(code: string): string {
	return code.replace(/[\s-]/g, "");
}

/**
 * Verify a code within ±`window` steps. Returns the matched step (store it
 * as `lastUsedStep` to block replay) or `null`.
 */
export function verifyTotp(secretBase32: string, code: string, options: VerifyTotpOptions = {}): number | null {
	const candidate = normalizeTotpInput(code);
	if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(candidate)) {
		return null;
	}
	let secret: Buffer;
	try {
		secret = base32Decode(secretBase32);
	} catch {
		return null;
	}
	const window = Math.max(0, options.window ?? TOTP_DEFAULT_WINDOW);
	const current = totpStep(options.nowMs ?? Date.now());
	let matched: number | null = null;
	// Check every step in the window (no early exit) to keep timing flat.
	for (let offset = -window; offset <= window; offset++) {
		const step = current + offset;
		if (step < 0) {
			continue;
		}
		if (constantTimeEqual(hotp(secret, step), candidate) && matched === null) {
			matched = step;
		}
	}
	if (matched === null) {
		return null;
	}
	if (typeof options.lastUsedStep === "number" && matched <= options.lastUsedStep) {
		return null;
	}
	return matched;
}

/** `otpauth://` URI for authenticator apps (paste / QR). */
export function buildOtpAuthUri(input: { issuer: string; accountName: string; secret: string }): string {
	const issuer = input.issuer.trim() || "Admin";
	const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(input.accountName)}`;
	const params = new URLSearchParams({
		secret: input.secret,
		issuer,
		algorithm: "SHA1",
		digits: String(TOTP_DIGITS),
		period: String(TOTP_STEP_SECONDS),
	});
	return `otpauth://totp/${label}?${params.toString()}`;
}

/** Group a base32 secret in blocks of 4 for manual entry. */
export function formatTotpSecretForDisplay(secret: string): string {
	return secret.replace(/(.{4})/g, "$1 ").trim();
}

/* ------------------------------------------------------------------------ */
/* Recovery codes                                                            */
/* ------------------------------------------------------------------------ */

export const RECOVERY_CODE_COUNT = 8;
/** Unambiguous alphabet (no 0/O, 1/I/L). */
const RECOVERY_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const RECOVERY_CODE_GROUP = 5;
const RECOVERY_CODE_GROUPS = 2;

/** `ABCDE-FGHJK` — ~49 bits each; plenty for single-use, rate-limited codes. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
	const codes = new Set<string>();
	while (codes.size < count) {
		const bytes = randomBytes(RECOVERY_CODE_GROUP * RECOVERY_CODE_GROUPS);
		const chars = [...bytes].map((byte) => RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length]).join("");
		const groups: string[] = [];
		for (let index = 0; index < RECOVERY_CODE_GROUPS; index++) {
			groups.push(chars.slice(index * RECOVERY_CODE_GROUP, (index + 1) * RECOVERY_CODE_GROUP));
		}
		codes.add(groups.join("-"));
	}
	return [...codes];
}

export function normalizeRecoveryCode(code: string): string {
	return code.replace(/[\s-]/g, "").toUpperCase();
}

/** Whether input looks like a recovery code (vs a 6-digit TOTP). */
export function looksLikeRecoveryCode(code: string): boolean {
	return /^[A-Z0-9]{10}$/.test(normalizeRecoveryCode(code)) && !/^\d+$/.test(normalizeRecoveryCode(code));
}

/**
 * SHA-256 of the normalised code. Recovery codes are high-entropy random
 * strings (not user-chosen), so a fast hash is sufficient and lets the
 * login path match with a single `$pull`.
 */
export function hashRecoveryCode(code: string): string {
	return createHash("sha256")
		.update(`recovery:${normalizeRecoveryCode(code)}`)
		.digest("hex");
}
