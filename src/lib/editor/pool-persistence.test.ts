import { describe, expect, test } from "bun:test";
import { openingSettled } from "./pool-persistence.svelte";

const pooled = new Set(["a", "b"]);
const opened = {
	openDone: true,
	key: "proj-1",
	hasSong: false,
	listed: true,
	timelineIn: true,
	used: ["a", "b"],
	has: (id: string) => pooled.has(id),
	loading: true,
};

describe("openingSettled", () => {
	test("the timeline's media in is enough, though the pool is still loading", () => {
		expect(openingSettled(opened)).toBe(true);
	});

	test("waits on media the timeline uses", () => {
		expect(openingSettled({ ...opened, used: ["a", "c"] })).toBe(false);
	});

	test("media that never arrives holds it only while something is loading", () => {
		expect(openingSettled({ ...opened, used: ["gone"], loading: false })).toBe(
			true,
		);
	});

	test("waits for the timeline and the pool's ids to be read", () => {
		expect(openingSettled({ ...opened, timelineIn: false })).toBe(false);
		expect(openingSettled({ ...opened, listed: false })).toBe(false);
	});

	test("an empty timeline has nothing to wait on", () => {
		expect(openingSettled({ ...opened, used: [] })).toBe(true);
	});

	test("a song still being registered has no key yet", () => {
		expect(openingSettled({ ...opened, key: null, hasSong: true })).toBe(false);
		expect(openingSettled({ ...opened, key: null, listed: false })).toBe(true);
	});

	test("waits for the opened files", () => {
		expect(openingSettled({ ...opened, openDone: false })).toBe(false);
	});
});
