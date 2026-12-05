/** The project's cycle clock, set by the editor from its tempo, and the playhead the
 * panel's cycled sliders read. */

import { untrack } from "svelte";
import { DEFAULT_CYCLE_CLOCK, type CycleClock } from "./cycle";
import { LINK_DISPLAY_FPS } from "../audio/link-display.svelte";

const clock = $state<CycleClock>({ ...DEFAULT_CYCLE_CLOCK });

export function setCycleClock(next: CycleClock) {
	clock.bpm = next.bpm;
	clock.beatOffset = next.beatOffset;
	clock.bars = next.bars;
}

export function cycleClock(): CycleClock {
	return clock;
}

const INTERVAL_MS = 1000 / LINK_DISPLAY_FPS - 2;
const shown = $state({ time: 0 });
let latest = 0;
let lastShown = -Infinity;
let trailing: ReturnType<typeof setTimeout> | null = null;

function show() {
	lastShown = performance.now();
	shown.time = latest;
}

/** Called with each drawn frame's timeline time. The panel follows at the link
 * display's rate; the last time drawn always lands. */
export function showCycleTime(time: number) {
	latest = time;
	if (performance.now() - lastShown >= INTERVAL_MS) {
		show();
		return;
	}
	trailing ??= setTimeout(() => {
		trailing = null;
		show();
	}, INTERVAL_MS);
}

/** The drawn frame's timeline time, read reactively only while the row is on screen. */
export function cycleTime(seen = true): number {
	return seen ? shown.time : untrack(() => shown.time);
}
