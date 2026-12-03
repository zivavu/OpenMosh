import { describe, expect, test } from "bun:test";
import type { EffectInstance } from "../effects/types";
import { flushSync, watchEffect } from "../testing/effect-root.svelte";
import { liveState } from "../testing/live-state.svelte";
import {
	LINK_DISPLAY_FPS,
	linkedValue,
	showLinkedValues,
} from "./link-display.svelte";

describe("linkedValue", () => {
	test("updates the panel at the display rate, not on every link write", () => {
		const effect = liveState({
			instanceId: "a",
			defId: "glow",
			enabled: true,
			values: { amount: 0 },
			volumeLinks: { amount: { min: 0, max: 1 } },
		} as unknown as EffectInstance);
		const seen: unknown[] = [];
		const dispose = watchEffect(() => {
			seen.push(linkedValue(effect, "amount"));
		});
		flushSync();
		const interval = 1000 / LINK_DISPLAY_FPS;
		let now = 1e6;
		showLinkedValues(now);
		flushSync();
		seen.length = 0;

		for (let frame = 1; frame <= 4; frame++) {
			effect.values.amount = frame / 10;
			now += interval / 4;
			showLinkedValues(now);
			flushSync();
		}
		expect(seen).toEqual([0.4]);

		effect.values.amount = 0;
		showLinkedValues(now + 1, true);
		flushSync();
		expect(seen).toEqual([0.4, 0]);
		dispose();
	});

	test("stops following the music while its row is off screen", () => {
		const effect = liveState({
			instanceId: "b",
			defId: "glow",
			enabled: true,
			values: { amount: 0 },
			volumeLinks: { amount: { min: 0, max: 1 } },
		} as unknown as EffectInstance);
		let runs = 0;
		const dispose = watchEffect(() => {
			linkedValue(effect, "amount", false);
			runs++;
		});
		flushSync();
		effect.values.amount = 0.5;
		showLinkedValues(2e6, true);
		flushSync();
		expect(runs).toBe(1);
		dispose();
	});
});
