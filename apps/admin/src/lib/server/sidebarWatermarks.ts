import { User, connectDB } from "@store/db";

/**
 * Per-admin "seen up to" watermarks for the sidebar badges (replaces
 * `$ne: seenByAdminIds` scans, which grew with every document).
 */

export const SIDEBAR_SEEN_SECTIONS = ["orders", "customers"] as const;
export type SidebarSeenSection = (typeof SIDEBAR_SEEN_SECTIONS)[number];

/** Never count further back than this — keeps a first-time / long-absent admin's badge bounded and the range query cheap. */
export const SIDEBAR_UNSEEN_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

const WATERMARK_FIELD: Record<SidebarSeenSection, "lastSeenOrdersAt" | "lastSeenCustomersAt"> = {
	orders: "lastSeenOrdersAt",
	customers: "lastSeenCustomersAt",
};

export function isSidebarSeenSection(value: unknown): value is SidebarSeenSection {
	return typeof value === "string" && (SIDEBAR_SEEN_SECTIONS as readonly string[]).includes(value);
}

/**
 * Effective lower bound for "unseen": the stored watermark, else the admin's
 * account creation, clamped to the look-back window. Rounded down to the
 * second so the cache key stays stable between polls.
 */
export function resolveSeenWatermarkMs(stored: Date | null | undefined, accountCreatedAt: Date | null | undefined, nowMs: number = Date.now()): number {
	const base = stored?.getTime() ?? accountCreatedAt?.getTime() ?? 0;
	const floor = nowMs - SIDEBAR_UNSEEN_LOOKBACK_MS;
	const effective = Math.min(Math.max(base, floor), nowMs);
	return Math.floor(effective / 1000) * 1000;
}

export async function loadSidebarWatermarks(userId: string, nowMs: number = Date.now()): Promise<{ ordersSinceMs: number; customersSinceMs: number }> {
	await connectDB();
	const user = await User.findById(userId)
		.select({ lastSeenOrdersAt: 1, lastSeenCustomersAt: 1, createdAt: 1 })
		.lean<{ lastSeenOrdersAt?: Date; lastSeenCustomersAt?: Date; createdAt?: Date }>();
	return {
		ordersSinceMs: resolveSeenWatermarkMs(user?.lastSeenOrdersAt, user?.createdAt, nowMs),
		customersSinceMs: resolveSeenWatermarkMs(user?.lastSeenCustomersAt, user?.createdAt, nowMs),
	};
}

/** Advance (never rewind) the admin's watermark for `section` to now. */
export async function markSidebarSectionSeen(userId: string, section: SidebarSeenSection, now: Date = new Date()): Promise<void> {
	await connectDB();
	await User.updateOne({ _id: userId }, { $max: { [WATERMARK_FIELD[section]]: now } });
}
