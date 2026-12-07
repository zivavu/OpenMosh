import { afterAll, describe, expect, test } from "bun:test";
import type { AudioManager } from "../audio/audio-manager.svelte";
import { flushSync, inEffectRoot } from "../testing/effect-root.svelte";
import { SingleClock } from "./editor-clock.svelte";
import type { SingleVideo } from "./single-video.svelte";

const globals = globalThis as Record<string, unknown>;
let frame: ((now: number) => void) | null = null;
globals.requestAnimationFrame = (job: (now: number) => void) => {
	frame = job;
	return 1;
};
globals.cancelAnimationFrame = () => {};
afterAll(() => {
	delete globals.requestAnimationFrame;
	delete globals.cancelAnimationFrame;
});

/** Run the waiting frame `seconds` from now. */
function runFrameIn(seconds: number) {
	frame?.(performance.now() + seconds * 1000);
}

function singleClock(lanes = false) {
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
				hasLanes: () => lanes,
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

	test("runs past the export length with no lanes, so cycles never jump", () => {
		const { clock, dispose } = singleClock();
		runFrameIn(10);
		expect(clock.time).toBeCloseTo(10, 1);
		dispose();
	});

	test("loops over the export length while lanes show the playhead", () => {
		const { clock, dispose } = singleClock(true);
		runFrameIn(10);
		expect(clock.time).toBeCloseTo(2, 1);
		dispose();
	});
});
