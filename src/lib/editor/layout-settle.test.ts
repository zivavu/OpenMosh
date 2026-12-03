import { describe, expect, test } from "bun:test";
import { flushSync, inEffectRoot } from "../testing/effect-root.svelte";
import { liveState } from "../testing/live-state.svelte";
import { LayoutSettle } from "./layout-settle.svelte";

describe("LayoutSettle", () => {
	test("settles at once with nothing pending", () => {
		const { value, dispose } = inEffectRoot(
			() => new LayoutSettle(() => false),
		);
		flushSync();
		expect(value.settled).toBe(true);
		dispose();
	});

	test("waits for the load, then stays settled when another starts", () => {
		const load = liveState({ pending: true });
		const { value, dispose } = inEffectRoot(
			() => new LayoutSettle(() => load.pending),
		);
		flushSync();
		expect(value.settled).toBe(false);
		load.pending = false;
		flushSync();
		expect(value.settled).toBe(true);
		load.pending = true;
		flushSync();
		expect(value.settled).toBe(true);
		dispose();
	});

	test("lets go at the cap when the load never ends", async () => {
		const { value, dispose } = inEffectRoot(
			() => new LayoutSettle(() => true, 10),
		);
		flushSync();
		expect(value.settled).toBe(false);
		await Bun.sleep(30);
		expect(value.settled).toBe(true);
		dispose();
	});
});
