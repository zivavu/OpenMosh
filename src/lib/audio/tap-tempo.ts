/** Tapping along to a song: the tempo from the gaps between taps, and where its beat
 * falls from when they landed in the song. */

export const MIN_BPM = 20;
export const MAX_BPM = 300;

/** Only the latest taps count, so a drifting start doesn't hold the average back. */
export const TAPS_KEPT = 8;

const clampBpm = (bpm: number) => Math.min(MAX_BPM, Math.max(MIN_BPM, bpm));

/** The BPM, to half a beat, of taps made at `times` (ms); null until there are two. */
export function tappedBpm(times: readonly number[]): number | null {
	if (times.length < 2) return null;
	const span = times[times.length - 1] - times[0];
	if (!(span > 0)) return null;
	const avgMs = span / (times.length - 1);
	return clampBpm(Math.round((60000 / avgMs) * 2) / 2);
}

/** Where in one beat the taps fell (seconds, 0..beat), averaged round the circle so
 * taps either side of the beat don't cancel out to half a beat off. */
export function tappedBeatOffset(
	songTimes: readonly number[],
	bpm: number,
): number | null {
	if (songTimes.length === 0 || !(bpm > 0)) return null;
	const beat = 60 / bpm;
	let x = 0;
	let y = 0;
	for (const t of songTimes) {
		const angle = (2 * Math.PI * t) / beat;
		x += Math.cos(angle);
		y += Math.sin(angle);
	}
	return wrapInBeat((Math.atan2(y, x) / (2 * Math.PI)) * beat, beat);
}

/** Halving or doubling a detection that locked onto the wrong pulse. */
export function scaledBpm(bpm: number, factor: 0.5 | 2): number {
	return clampBpm(Math.round(bpm * factor * 2) / 2);
}

/** The offset moved by `by` seconds, kept inside one beat. */
export function nudgedBeatOffset(
	offset: number,
	by: number,
	bpm: number,
): number {
	const moved = offset + by;
	return bpm > 0 ? wrapInBeat(moved, 60 / bpm) : Math.max(0, moved);
}

/** To the millisecond, in 0..beat; rounding up to a whole beat lands back on 0. */
function wrapInBeat(t: number, beat: number): number {
	const ms = Math.round((((t % beat) + beat) % beat) * 1000) / 1000;
	return ms >= beat ? 0 : ms;
}
