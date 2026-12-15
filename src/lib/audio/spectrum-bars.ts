/** Turns raw FFT bins into Audio Bars heights: one band per bar on a log-like scale,
 * read through a dB window under the song's loud parts, falling under gravity. The loud
 * parts come from the song profile; until it's in, the ceilings learn them as it plays. */

import { SPECTRUM_MAX_DB, SPECTRUM_MIN_DB } from "./offline-audio";
import { activeSongProfile, type SongProfile } from "./song-profile";

const FREQ_MIN = 30;
/** Most lossy files cut off around here; bars above it would never move. */
const FREQ_MAX = 16000;
/** Bends the scale toward linear below about this, so the sub-bass, which only a few
 * FFT bins resolve, doesn't spend a fifth of the bars moving in lockstep. */
const SCALE_KNEE = 50;
/** Music loses roughly this much per octave; adding it back lets the highs reach the top. */
const TILT_DB_PER_OCTAVE = 3;
const TILT_PIVOT = 1000;
/** Span of the window under the ceiling: anything this far below it draws nothing. */
const RANGE_DB = 36;
/** How far each bar's window follows its own loudest moments instead of the loudest
 * bar's, so a band that's quiet all song still reaches the top on its own hits. */
const BAND_CONTRAST = 0.5;
/** Where the learned ceiling starts: about where a loud master's chorus peaks, so an
 * intro reads as an intro instead of being stretched to full height before the drop. */
const CEIL_START_DB = -24;
/** Slow both ways, so the window holds the song's loud parts rather than its last few
 * seconds: a quiet stretch stays small and a drop towers over it. */
const CEIL_RISE_TAU = 1;
const CEIL_FALL_TAU = 60;
/** Lowest the ceiling sinks, so a quiet recording, fade tail or room tone isn't
 * stretched to full height. */
const MIN_CEIL_DB = -30;
/** A cap rests on its high point this long before it starts to fall. */
const PEAK_HOLD = 0.35;
/** A cap's fall acceleration, in heights per second squared. */
const PEAK_GRAVITY = 2.5;

interface BarState {
	count: number;
	ceil: number;
	/** Each bar's own ceiling, on the same rise and fall as the shared one. */
	bandCeil: Float32Array;
	target: Float32Array;
	level: Float32Array;
	velocity: Float32Array;
	peak: Float32Array;
	peakVelocity: Float32Array;
	peakHold: Float32Array;
	/** Interleaved level and cap per bar, 0-255, ready for an RG8 texture. */
	out: Uint8Array;
}

/** Keyed by effect instance: bar count and Smoothing are per-effect parameters. */
const states = new Map<string, BarState>();

/** Call on any signal discontinuity: seek, track change, export start. */
export function resetSpectrumBars(): void {
	states.clear();
}

/** Forget one instance's state when the effect goes away. */
export function dropSpectrumBars(key: string): void {
	states.delete(key);
}

function scale(hz: number): number {
	return Math.log(1 + hz / SCALE_KNEE);
}

const edgeCache = new Map<number, Float32Array>();

/** Band edges in Hz, `count + 1` of them, evenly spaced on the bar scale. */
export function barEdges(count: number): Float32Array {
	let edges = edgeCache.get(count);
	if (!edges) {
		edges = new Float32Array(count + 1);
		const lo = scale(FREQ_MIN);
		const hi = scale(FREQ_MAX);
		for (let i = 0; i <= count; i++) {
			edges[i] = SCALE_KNEE * (Math.exp(lo + ((hi - lo) * i) / count) - 1);
		}
		edgeCache.set(count, edges);
	}
	return edges;
}

interface BarBinLayout {
	i0: Int32Array;
	i1: Int32Array;
	frac: Float32Array;
	kStart: Int32Array;
	kEnd: Int32Array;
	tiltDb: Float32Array;
}

const layoutCache = new Map<string, BarBinLayout>();
const DB_SCALE = (SPECTRUM_MAX_DB - SPECTRUM_MIN_DB) / 255;

function getBarBinLayout(
	bars: number,
	binCount: number,
	sampleRate: number,
): BarBinLayout {
	const key = `${bars}:${binCount}:${sampleRate}`;
	let layout = layoutCache.get(key);
	if (layout) return layout;
	const edges = barEdges(bars);
	const binHz = sampleRate / 2 / binCount;
	const last = binCount - 1;
	const i0 = new Int32Array(bars);
	const i1 = new Int32Array(bars);
	const frac = new Float32Array(bars);
	const kStart = new Int32Array(bars);
	const kEnd = new Int32Array(bars);
	const tiltDb = new Float32Array(bars);
	for (let b = 0; b < bars; b++) {
		const lo = edges[b];
		const hi = edges[b + 1];
		const centre = Math.sqrt(lo * hi);
		const x = Math.min(centre / binHz, last);
		const idx0 = Math.floor(x);
		i0[b] = idx0;
		i1[b] = Math.min(idx0 + 1, last);
		frac[b] = x - idx0;
		kStart[b] = Math.ceil(lo / binHz);
		kEnd[b] = Math.min(Math.floor(hi / binHz), last);
		tiltDb[b] = TILT_DB_PER_OCTAVE * Math.log2(centre / TILT_PIVOT);
	}
	layout = { i0, i1, frac, kStart, kEnd, tiltDb };
	if (layoutCache.size >= 16) {
		layoutCache.delete(layoutCache.keys().next().value!);
	}
	layoutCache.set(key, layout);
	return layout;
}

/** Loudest bin in the band, or the value interpolated at its centre when the band is
 * narrower than a bin, in dB with the tilt applied. */
function readBandDb(bins: Uint8Array, layout: BarBinLayout, b: number): number {
	const t = layout.frac[b];
	let byte = bins[layout.i0[b]] * (1 - t) + bins[layout.i1[b]] * t;
	const end = layout.kEnd[b];
	for (let k = layout.kStart[b]; k <= end; k++) {
		if (bins[k] > byte) byte = bins[k];
	}
	return SPECTRUM_MIN_DB + byte * DB_SCALE + layout.tiltDb[b];
}

function topOf(ceil: number, own: number): number {
	const shared = Math.max(ceil, MIN_CEIL_DB);
	return shared + (Math.max(own, MIN_CEIL_DB) - shared) * BAND_CONTRAST;
}

const songTops = new WeakMap<SongProfile, Map<number, Float32Array>>();

/** Each bar's ceiling from the whole song's loud parts, so it never depends on what
 * has played so far. */
function songTopsOf(profile: SongProfile, bars: number): Float32Array {
	let byCount = songTops.get(profile);
	if (!byCount) {
		byCount = new Map();
		songTops.set(profile, byCount);
	}
	let tops = byCount.get(bars);
	if (!tops) {
		const layout = getBarBinLayout(
			bars,
			profile.loud.length,
			profile.sampleRate,
		);
		tops = new Float32Array(bars);
		let ceil = -Infinity;
		for (let b = 0; b < bars; b++) {
			tops[b] = readBandDb(profile.loud, layout, b);
			if (tops[b] > ceil) ceil = tops[b];
		}
		for (let b = 0; b < bars; b++) tops[b] = topOf(ceil, tops[b]);
		byCount.set(bars, tops);
	}
	return tops;
}

/** Seconds a bar takes to fall its full height from rest, for a smoothing amount. */
export function barFallTime(smoothing: number): number {
	const s = Math.max(0, Math.min(1, smoothing));
	return 0.15 + s * s * 0.95;
}

/** Rise time constant: instant with no smoothing, so a kick lands on its frame. */
function barAttack(smoothing: number): number {
	const s = Math.max(0, Math.min(1, smoothing));
	return 0.1 * s * s;
}

function createState(count: number): BarState {
	return {
		count,
		ceil: CEIL_START_DB,
		bandCeil: new Float32Array(count).fill(CEIL_START_DB),
		target: new Float32Array(count),
		level: new Float32Array(count),
		velocity: new Float32Array(count),
		peak: new Float32Array(count),
		peakVelocity: new Float32Array(count),
		peakHold: new Float32Array(count),
		out: new Uint8Array(count * 2),
	};
}

/** A stalled clock would otherwise drop every bar in one step. */
function stepOf(dt: number): number {
	return Math.max(0, Math.min(dt, 0.25));
}

/** Step one instance's bars by `dt` seconds and return them as interleaved level and
 * cap bytes. The buffer is reused, valid until the next call for the same key. Null
 * bins read as silence, so the bars fall rather than freeze when the music stops. */
export function stepSpectrumBars(
	key: string,
	bins: Uint8Array | null,
	sampleRate: number,
	dt: number,
	count: number,
	smoothing: number,
): Uint8Array {
	const bars = Math.max(1, Math.floor(count));
	let state = states.get(key);
	if (!state || state.count !== bars) {
		state = createState(bars);
		states.set(key, state);
	}
	const step = stepOf(dt);
	const target = state.target;
	target.fill(0);

	if (bins && bins.length > 1 && sampleRate > 0) {
		const layout = getBarBinLayout(bars, bins.length, sampleRate);
		const profile = activeSongProfile();
		const tops = profile ? songTopsOf(profile, bars) : null;
		if (tops) {
			for (let b = 0; b < bars; b++) {
				const db = readBandDb(bins, layout, b);
				const v = (db - (tops[b] - RANGE_DB)) / RANGE_DB;
				target[b] = v < 0 ? 0 : v > 1 ? 1 : v;
			}
		} else {
			let loudest = -Infinity;
			for (let b = 0; b < bars; b++) {
				const db = readBandDb(bins, layout, b);
				target[b] = db;
				if (db > loudest) loudest = db;
			}
			// Without a profile yet, the ceilings learn the song as it plays.
			const tau = loudest > state.ceil ? CEIL_RISE_TAU : CEIL_FALL_TAU;
			state.ceil += (loudest - state.ceil) * (1 - Math.exp(-step / tau));
			const riseK = 1 - Math.exp(-step / CEIL_RISE_TAU);
			const fallK = 1 - Math.exp(-step / CEIL_FALL_TAU);
			for (let b = 0; b < bars; b++) {
				const db = target[b];
				const bc = state.bandCeil[b];
				state.bandCeil[b] += (db - bc) * (db > bc ? riseK : fallK);
				const top = topOf(state.ceil, state.bandCeil[b]);
				const v = (db - (top - RANGE_DB)) / RANGE_DB;
				target[b] = v < 0 ? 0 : v > 1 ? 1 : v;
			}
		}
	}

	const attack = barAttack(smoothing);
	const attackK = attack > 0 ? 1 - Math.exp(-step / attack) : 1;
	const fall = barFallTime(smoothing);
	const gravity = 2 / (fall * fall);
	const { level, velocity, peak, peakVelocity, peakHold, out } = state;
	for (let b = 0; b < bars; b++) {
		if (target[b] >= level[b]) {
			level[b] += (target[b] - level[b]) * attackK;
			velocity[b] = 0;
		} else {
			velocity[b] += gravity * step;
			level[b] = Math.max(target[b], level[b] - velocity[b] * step);
		}

		if (level[b] >= peak[b]) {
			peak[b] = level[b];
			peakVelocity[b] = 0;
			peakHold[b] = PEAK_HOLD;
		} else if (peakHold[b] > 0) {
			peakHold[b] -= step;
		} else {
			peakVelocity[b] += PEAK_GRAVITY * step;
			peak[b] = Math.max(level[b], peak[b] - peakVelocity[b] * step);
		}

		out[b * 2] = Math.round(level[b] * 255);
		out[b * 2 + 1] = Math.round(peak[b] * 255);
	}
	return out;
}
