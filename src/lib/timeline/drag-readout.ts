/** What a clip drag says by the pointer: where the dragged edge is, and how long the
 * clip runs, in beats too when there's a tempo. */

import { formatTime } from "../audio/audio-utils";
import type { ClipDrag } from "./clip-drag";

/** `1:02.40`: to the hundredth, finer than a frame matters for placing by eye. */
export function readoutTime(sec: number): string {
	const t = Math.max(0, sec);
	const cs = Math.floor(((t * 100) % 100) + 1e-6);
	return `${formatTime(t)}.${String(cs).padStart(2, "0")}`;
}

function beats(seconds: number, bpm: number): string {
	const n = Math.round(((seconds * bpm) / 60) * 10) / 10;
	return `${n} ${n === 1 ? "beat" : "beats"}`;
}

export function clipDragReadout(
	mode: ClipDrag["mode"],
	clip: { start: number; end: number },
	bpm: number,
): string {
	if (mode === "boundary") return readoutTime(clip.end);
	const at = mode === "end" ? clip.end : clip.start;
	const length = clip.end - clip.start;
	const long = `${length.toFixed(2)} s`;
	return bpm > 0
		? `${readoutTime(at)} · ${long} · ${beats(length, bpm)}`
		: `${readoutTime(at)} · ${long}`;
}
