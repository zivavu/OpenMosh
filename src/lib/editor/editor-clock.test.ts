import { afterAll, describe, expect, test } from "bun:test";
import type { AudioManager } from "../audio/audio-manager.svelte";
import { flushSync, inEffectRoot } from "../testing/effect-root.svelte";
import { SingleClock } from "./editor-clock.svelte";
import type { SingleVideo } from "./single-video.svelte";

const globals = globalThis as Record<string, unknown>;
globals.requestAnimationFrame = () => 1;
globals.cancelAnimationFrame = () => {};
afterAll(() => {
	delete globals.requestAnimationFrame;
	delete globals.cancelAnimationFrame;
});

function singleClock() {
	const { value: clock, dispose } = inEffectRoot(
		() =>
			new SingleClock({
				audio: { trackFile: null, trackDuration: 0 } as AudioManager,
				video: { duration: 0 } as SingleVideo,
				isVideo: () => false,
				marker: () => null,
				exportLength: () => 4,
				loop: () => false,
				setLoop: () => {},
			}),
	);
	flushSync();
	return { clock, dispose };
}

describe("SingleClock", () => {
	test("opens playing with no song", () => {
		const { clock, dispose } = singleClock();
		expect(clock.running).toBe(true);
		dispose();
	});
});
