/** The link tick writes linked params every frame; the panel shows them at a fixed
 * rate, since redrawing every linked slider at the display's refresh rate costs more
 * than the picture it follows. */

import { untrack } from "svelte";
import type { EffectInstance } from "../effects/types";

export const LINK_DISPLAY_FPS = 60;
// Slack so a display at this rate, whose frames jitter around the interval, skips none.
const INTERVAL_MS = 1000 / LINK_DISPLAY_FPS - 2;

const display = $state({ frame: 0 });
let lastShown = -Infinity;

/** Called after each link tick; `force` for a settle, which must show at once. */
export function showLinkedValues(now: number, force = false) {
	if (!force && now - lastShown < INTERVAL_MS) return;
	lastShown = now;
	display.frame++;
}

/** A linked param's value, read reactively only at the display rate, and not at all
 * while its row is off screen: coming back into view reads it again. */
export function linkedValue(
	effect: EffectInstance,
	key: string,
	seen = true,
): number | string {
	if (seen) display.frame;
	return untrack(() => effect.values[key]);
}
