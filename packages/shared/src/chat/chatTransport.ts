/**
 * Polling transport for chat UIs. Closed = zero timers; open = visibility-
 * aware polling that costs nothing while nobody is looking:
 *
 *   - Focused tab: every `pollIntervalMsFocused` (floored at 10s), backing
 *     off to 20s after 5 idle minutes.
 *   - Hidden tab: **no polling**. Resumes with an immediate tick when the tab
 *     becomes visible again.
 *   - 15 minutes without activity (`touch()` / user input / new messages):
 *     polling stops; the next visibility change or user input resumes it.
 *   - `expectReply()` after the customer sends: short-interval burst so an
 *     async (background) assistant reply shows up within seconds.
 */

export interface CreateChatTransportOptions {
	pollIntervalMsFocused: number;
	/**
	 * Legacy: interval while the tab is hidden. Hidden tabs no longer poll, so
	 * this is only used as a floor for the idle backoff.
	 */
	pollIntervalMsBlurred: number;
	onTick: () => void | Promise<void>;
	onError?: (error: unknown) => void;
}

export interface ChatTransport {
	start(): void;
	stop(): void;
	touch(): void;
	/** Run a tick immediately (e.g. when the tab regains visibility). */
	pollNow(): void;
	/** Poll quickly for a short window (reply expected, e.g. async assistant). */
	expectReply(windowMs?: number): void;
	/** End an `expectReply()` burst early (the reply arrived). */
	settleReply(): void;
	isRunning(): boolean;
}

/** Floor for the focused interval — 5s polling was 720 requests/hour/tab. */
export const CHAT_POLL_MIN_FOCUSED_MS = 10_000;
const IDLE_BACKOFF_MS = 5 * 60_000;
const IDLE_BACKOFF_INTERVAL_MS = 20_000;
/** No activity for this long → stop polling until visibility/input resumes it. */
const IDLE_STOP_MS = 15 * 60_000;
const REPLY_BURST_INTERVAL_MS = 3_000;
const REPLY_BURST_DEFAULT_WINDOW_MS = 45_000;

const RESUME_INPUT_EVENTS = ["pointerdown", "keydown", "touchstart", "wheel"] as const;

function isDocumentHidden(): boolean {
	return typeof document !== "undefined" && document.hidden;
}

export function createChatTransport(options: CreateChatTransportOptions): ChatTransport {
	let running = false;
	/** Running but parked (hidden tab or idle) — no timer scheduled. */
	let parked = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let lastActivityAt = 0;
	let burstUntil = 0;
	let listenersAttached = false;
	/** A tick is awaiting `onTick` — duplicate immediate requests are dropped. */
	let ticking = false;

	const focusedInterval = Math.max(CHAT_POLL_MIN_FOCUSED_MS, options.pollIntervalMsFocused);

	function clearTimer(): void {
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
	}

	function getInterval(): number {
		if (Date.now() < burstUntil) return REPLY_BURST_INTERVAL_MS;
		const idleMs = Date.now() - lastActivityAt;
		if (idleMs >= IDLE_BACKOFF_MS) return Math.max(focusedInterval, IDLE_BACKOFF_INTERVAL_MS, Math.min(options.pollIntervalMsBlurred, 60_000));
		return focusedInterval;
	}

	function shouldPark(): boolean {
		return isDocumentHidden() || (Date.now() - lastActivityAt >= IDLE_STOP_MS && Date.now() >= burstUntil);
	}

	function scheduleNext(): void {
		clearTimer();
		if (!running) return;
		if (shouldPark()) {
			parked = true;
			return;
		}
		parked = false;
		timer = setTimeout(() => void tick(), getInterval());
	}

	async function tick(): Promise<void> {
		timer = undefined;
		if (!running || ticking) return;
		if (shouldPark()) {
			parked = true;
			return;
		}
		ticking = true;
		try {
			await options.onTick();
		} catch (error) {
			options.onError?.(error);
		} finally {
			ticking = false;
			scheduleNext();
		}
	}

	function resume(): void {
		if (!running || !parked || isDocumentHidden()) return;
		lastActivityAt = Date.now();
		parked = false;
		clearTimer();
		void tick();
	}

	function onVisibilityChange(): void {
		if (isDocumentHidden()) {
			// Park immediately — no requests from background tabs.
			clearTimer();
			parked = true;
			return;
		}
		resume();
	}

	function onUserInput(): void {
		if (parked) {
			resume();
		} else {
			lastActivityAt = Date.now();
		}
	}

	function attachListeners(): void {
		if (listenersAttached || typeof document === "undefined") return;
		listenersAttached = true;
		document.addEventListener("visibilitychange", onVisibilityChange);
		for (const event of RESUME_INPUT_EVENTS) {
			window.addEventListener(event, onUserInput, { passive: true });
		}
	}

	function detachListeners(): void {
		if (!listenersAttached) return;
		listenersAttached = false;
		document.removeEventListener("visibilitychange", onVisibilityChange);
		for (const event of RESUME_INPUT_EVENTS) {
			window.removeEventListener(event, onUserInput);
		}
	}

	return {
		start() {
			if (running) return;
			running = true;
			parked = false;
			lastActivityAt = Date.now();
			attachListeners();
			void tick();
		},
		stop() {
			running = false;
			parked = false;
			burstUntil = 0;
			clearTimer();
			detachListeners();
		},
		touch() {
			lastActivityAt = Date.now();
		},
		pollNow() {
			if (!running) return;
			lastActivityAt = Date.now();
			if (isDocumentHidden()) {
				parked = true;
				return;
			}
			clearTimer();
			parked = false;
			void tick();
		},
		expectReply(windowMs = REPLY_BURST_DEFAULT_WINDOW_MS) {
			if (!running) return;
			lastActivityAt = Date.now();
			burstUntil = Date.now() + windowMs;
			if (isDocumentHidden()) {
				parked = true;
				return;
			}
			// Re-arm on the short interval (don't tick immediately — the reply
			// was just requested and can't be ready yet).
			parked = false;
			clearTimer();
			timer = setTimeout(() => void tick(), REPLY_BURST_INTERVAL_MS);
		},
		settleReply() {
			if (burstUntil === 0) return;
			burstUntil = 0;
			if (running && !parked) scheduleNext();
		},
		isRunning() {
			return running;
		},
	};
}
