import { describe, expect, it } from "vitest";

import { compareStoredChatMessages, mergeStoredChatMessages, pageStoredChatMessages } from "./messagePagination";

interface Stored {
	_id?: string;
	createdAt: Date;
	body: string;
}

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds));
const msg = (id: string, seconds: number, body = id): Stored => ({ _id: id, createdAt: at(seconds), body });

describe("compareStoredChatMessages", () => {
	it("orders by createdAt, then _id for same-millisecond ties", () => {
		const list = [msg("b", 1), msg("a", 1), msg("c", 0)];
		expect([...list].sort(compareStoredChatMessages).map((message) => message._id)).toEqual(["c", "a", "b"]);
	});
});

describe("mergeStoredChatMessages", () => {
	it("de-duplicates by _id with the later source winning, sorted oldest → newest", () => {
		const embedded = [msg("m1", 1, "old"), msg("m2", 2)];
		const collection = [msg("m1", 1, "fresh"), msg("m3", 3)];
		const merged = mergeStoredChatMessages(embedded, collection);
		expect(merged.map((message) => message._id)).toEqual(["m1", "m2", "m3"]);
		expect(merged[0].body).toBe("fresh");
	});

	it("keeps messages without an id and handles empty sources", () => {
		const merged = mergeStoredChatMessages<Stored>([], [{ createdAt: at(5), body: "no-id" }, msg("m1", 1)]);
		expect(merged.map((message) => message.body)).toEqual(["m1", "no-id"]);
		expect(mergeStoredChatMessages<Stored>([], [])).toEqual([]);
	});

	it("sorts an out-of-order embedded array", () => {
		const merged = mergeStoredChatMessages([msg("m3", 3), msg("m1", 1)], [msg("m2", 2)]);
		expect(merged.map((message) => message._id)).toEqual(["m1", "m2", "m3"]);
	});
});

describe("pageStoredChatMessages", () => {
	const timeline = [1, 2, 3, 4, 5, 6, 7].map((second) => msg(`m${second}`, second));

	it("returns the latest page and flags older history", () => {
		const page = pageStoredChatMessages(timeline, { limit: 3 });
		expect(page.messages.map((message) => message._id)).toEqual(["m5", "m6", "m7"]);
		expect(page.hasMoreOlder).toBe(true);
	});

	it("returns the page before a cursor", () => {
		const page = pageStoredChatMessages(timeline, { beforeId: "m5", limit: 3 });
		expect(page.messages.map((message) => message._id)).toEqual(["m2", "m3", "m4"]);
		expect(page.hasMoreOlder).toBe(true);
		const first = pageStoredChatMessages(timeline, { beforeId: "m3", limit: 3 });
		expect(first.messages.map((message) => message._id)).toEqual(["m1", "m2"]);
		expect(first.hasMoreOlder).toBe(false);
	});

	it("returns nothing for an unknown cursor", () => {
		expect(pageStoredChatMessages(timeline, { beforeId: "missing", limit: 3 })).toEqual({ messages: [], hasMoreOlder: false });
	});

	it("returns messages at/after `since` (inclusive boundary)", () => {
		const page = pageStoredChatMessages(timeline, { sinceMillis: at(6).getTime(), limit: 3 });
		expect(page.messages.map((message) => message._id)).toEqual(["m6", "m7"]);
		expect(page.hasMoreOlder).toBe(true);
		expect(pageStoredChatMessages(timeline, { sinceMillis: at(99).getTime() }).messages).toEqual([]);
	});

	it("pages a merged embedded + collection timeline", () => {
		const merged = mergeStoredChatMessages([msg("m1", 1), msg("m2", 2)], [msg("m2", 2), msg("m3", 3)]);
		const page = pageStoredChatMessages(merged, { limit: 2 });
		expect(page.messages.map((message) => message._id)).toEqual(["m2", "m3"]);
		expect(page.hasMoreOlder).toBe(true);
	});
});
