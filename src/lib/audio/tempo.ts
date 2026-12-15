export interface TempoEstimate {
	bpm: number;
	/** Seconds to the first beat. */
	offset: number;
}

/** Results land in [90, 180), where essentia's RhythmExtractor2013 puts most songs. */
const OCTAVE_LOW = 90;
export const FRAMES_PER_SECOND = 100;

interface FftPlan {
	bitRev: Uint32Array;
	wRe: Float64Array;
	wIm: Float64Array;
	rRe: Float64Array;
	rIm: Float64Array;
}

const MAX_FFT_PLANS = 8;
const fftPlans = new Map<number, FftPlan>();

function getFftPlan(n: number): FftPlan {
	let plan = fftPlans.get(n);
	if (plan) {
		fftPlans.delete(n);
		fftPlans.set(n, plan);
		return plan;
	}
	const bitRev = new Uint32Array(n);
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		bitRev[i] = j;
	}
	const wRe = new Float64Array(n - 1);
	const wIm = new Float64Array(n - 1);
	let idx = 0;
	for (let len = 2; len <= n; len <<= 1) {
		const angle = (-2 * Math.PI) / len;
		const half = len >> 1;
		for (let j = 0; j < half; j++) {
			wRe[idx] = Math.cos(angle * j);
			wIm[idx] = Math.sin(angle * j);
			idx++;
		}
	}
	// Twiddles for unpacking a 2*n real FFT from an n-point complex FFT.
	const rRe = new Float64Array(n);
	const rIm = new Float64Array(n);
	const rAngle = -Math.PI / n;
	for (let k = 0; k < n; k++) {
		rRe[k] = Math.cos(rAngle * k);
		rIm[k] = Math.sin(rAngle * k);
	}
	plan = { bitRev, wRe, wIm, rRe, rIm };
	if (fftPlans.size >= MAX_FFT_PLANS) {
		fftPlans.delete(fftPlans.keys().next().value!);
	}
	fftPlans.set(n, plan);
	return plan;
}

/** In-place iterative radix-2 complex FFT; `inverse` skips the 1/n scale. */
function fft(re: Float64Array, im: Float64Array, inverse = false): void {
	const n = re.length;
	const { bitRev, wRe, wIm } = getFftPlan(n);
	for (let i = 1; i < n; i++) {
		const j = bitRev[i];
		if (i < j) {
			const tr = re[i];
			re[i] = re[j];
			re[j] = tr;
			const ti = im[i];
			im[i] = im[j];
			im[j] = ti;
		}
	}
	// Stage len = 2: twiddle is (1, 0).
	for (let i = 0; i < n; i += 2) {
		const r0 = re[i];
		const i0 = im[i];
		const r1 = re[i + 1];
		const i1 = im[i + 1];
		re[i] = r0 + r1;
		im[i] = i0 + i1;
		re[i + 1] = r0 - r1;
		im[i + 1] = i0 - i1;
	}
	// Stage len = 4: twiddles are (1, 0) and (0, +-1).
	if (n >= 4) {
		if (inverse) {
			for (let i = 0; i < n; i += 4) {
				const r0 = re[i];
				const i0 = im[i];
				const r2 = re[i + 2];
				const i2 = im[i + 2];
				re[i] = r0 + r2;
				im[i] = i0 + i2;
				re[i + 2] = r0 - r2;
				im[i + 2] = i0 - i2;

				const r1 = re[i + 1];
				const i1 = im[i + 1];
				const r3 = re[i + 3];
				const i3 = im[i + 3];
				re[i + 1] = r1 - i3;
				im[i + 1] = i1 + r3;
				re[i + 3] = r1 + i3;
				im[i + 3] = i1 - r3;
			}
		} else {
			for (let i = 0; i < n; i += 4) {
				const r0 = re[i];
				const i0 = im[i];
				const r2 = re[i + 2];
				const i2 = im[i + 2];
				re[i] = r0 + r2;
				im[i] = i0 + i2;
				re[i + 2] = r0 - r2;
				im[i + 2] = i0 - i2;

				const r1 = re[i + 1];
				const i1 = im[i + 1];
				const r3 = re[i + 3];
				const i3 = im[i + 3];
				re[i + 1] = r1 + i3;
				im[i + 1] = i1 - r3;
				re[i + 3] = r1 - i3;
				im[i + 3] = i1 + r3;
			}
		}
	}
	let stageBase = 3;
	if (inverse) {
		for (let len = 8; len <= n; len <<= 1) {
			const half = len >> 1;
			for (let i = 0; i < n; i += len) {
				for (let j = 0; j < half; j++) {
					const a = i + j;
					const b = a + half;
					const cr = wRe[stageBase + j];
					const ci = -wIm[stageBase + j];
					const br = re[b];
					const bi = im[b];
					const vr = br * cr - bi * ci;
					const vi = br * ci + bi * cr;
					re[b] = re[a] - vr;
					im[b] = im[a] - vi;
					re[a] += vr;
					im[a] += vi;
				}
			}
			stageBase += half;
		}
	} else {
		for (let len = 8; len <= n; len <<= 1) {
			const half = len >> 1;
			for (let i = 0; i < n; i += len) {
				for (let j = 0; j < half; j++) {
					const a = i + j;
					const b = a + half;
					const cr = wRe[stageBase + j];
					const ci = wIm[stageBase + j];
					const br = re[b];
					const bi = im[b];
					const vr = br * cr - bi * ci;
					const vi = br * ci + bi * cr;
					re[b] = re[a] - vr;
					im[b] = im[a] - vi;
					re[a] += vr;
					im[a] += vi;
				}
			}
			stageBase += half;
		}
	}
}

/** About 46 ms, a power of two: 2048 samples at 44.1 or 48 kHz. */
function frameSize(sampleRate: number): number {
	return 2 ** Math.round(Math.log2(sampleRate * 0.046));
}

/** Log-compressed spectral flux at FRAMES_PER_SECOND, over the whole spectrum and
 * below 150 Hz (the kick). Frame f is centred half a frame after f hops. */
function onsetEnvelopes(
	samples: Float32Array,
	sampleRate: number,
): { full: Float64Array; low: Float64Array } {
	const hop = sampleRate / FRAMES_PER_SECOND;
	const frame = frameSize(sampleRate);
	const half = frame >> 1;
	const quarter = half >> 1;
	const count = Math.max(0, Math.floor((samples.length - frame) / hop) + 1);
	const bins = Math.min(half, Math.round((11000 * frame) / sampleRate));
	const lowBins = Math.max(2, Math.round((150 * frame) / sampleRate));
	const window = new Float64Array(frame);
	for (let i = 0; i < frame; i++)
		window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frame);

	const re = new Float64Array(half);
	const im = new Float64Array(half);
	const { rRe, rIm } = getFftPlan(half);
	let prev = new Float64Array(bins);
	let cur = new Float64Array(bins);
	const full = new Float64Array(count);
	const low = new Float64Array(count);
	for (let f = 0; f < count; f++) {
		const start = Math.round(f * hop);
		// Real-input FFT: pack even samples into re and odd into im for an N/2 complex FFT.
		for (let i = 0; i < half; i++) {
			const j = i << 1;
			re[i] = samples[start + j] * window[j];
			im[i] = samples[start + j + 1] * window[j + 1];
		}
		fft(re, im);
		for (let k = 1; k <= quarter; k++) {
			const kp = half - k;
			const zrk = re[k];
			const zik = im[k];
			const zrp = re[kp];
			const zip = im[kp];
			const er = 0.5 * (zrk + zrp);
			const ei = 0.5 * (zik - zip);
			const or = 0.5 * (zik + zip);
			const oi = -0.5 * (zrk - zrp);
			const wr = rRe[k];
			const wi = rIm[k];
			const tr = wr * or - wi * oi;
			const ti = wr * oi + wi * or;
			if (k < bins) {
				const xr = er + tr;
				const xi = ei + ti;
				cur[k] = Math.log1p(100 * Math.sqrt(xr * xr + xi * xi));
			}
			if (kp < bins && kp !== k) {
				const xr = er - tr;
				const xi = ti - ei;
				cur[kp] = Math.log1p(100 * Math.sqrt(xr * xr + xi * xi));
			}
		}
		let sum = 0;
		let lowSum = 0;
		if (f > 0) {
			for (let k = 1; k < bins; k++) {
				const diff = cur[k] - prev[k];
				if (diff > 0) {
					sum += diff;
					if (k <= lowBins) lowSum += diff;
				}
			}
		}
		full[f] = sum;
		low[f] = lowSum;
		const tmp = prev;
		prev = cur;
		cur = tmp;
	}
	return { full: detrend(full), low: detrend(low) };
}

/** Subtracts a moving average so sustained loudness doesn't read as onsets. */
function detrend(flux: Float64Array): Float64Array {
	const count = flux.length;
	const half = Math.round(FRAMES_PER_SECOND * 0.25);
	const out = new Float64Array(count);
	let acc = 0;
	for (let i = 0; i < Math.min(count, half); i++) acc += flux[i];
	for (let i = 0; i < count; i++) {
		if (i + half < count) acc += flux[i + half];
		if (i - half - 1 >= 0) acc -= flux[i - half - 1];
		const n = Math.min(count - 1, i + half) - Math.max(0, i - half) + 1;
		out[i] = Math.max(0, flux[i] - acc / n);
	}
	return out;
}

export function onsetEnvelope(
	samples: Float32Array,
	sampleRate: number,
): Float64Array {
	return onsetEnvelopes(samples, sampleRate).full;
}

/** Unbiased autocorrelation via FFT, normalised so lag 0 is 1. */
function autocorrelate(x: Float64Array, maxLag: number): Float64Array {
	let n = 1;
	while (n < x.length * 2) n <<= 1;
	const re = new Float64Array(n);
	const im = new Float64Array(n);
	re.set(x);
	fft(re, im);
	for (let i = 0; i < n; i++) {
		re[i] = re[i] * re[i] + im[i] * im[i];
		im[i] = 0;
	}
	fft(re, im, true);
	const out = new Float64Array(maxLag + 1);
	const zero = re[0] / x.length || 1;
	for (let lag = 0; lag <= maxLag && lag < x.length; lag++)
		out[lag] = re[lag] / (x.length - lag) / zero;
	return out;
}

function sampleAt(a: Float64Array, pos: number): number {
	const i = Math.floor(pos);
	if (i + 1 >= a.length) return 0;
	const t = pos - i;
	return a[i] * (1 - t) + a[i + 1] * t;
}

function meanOf(env: Float64Array): number {
	let sum = 0;
	for (let i = 0; i < env.length; i++) sum += env[i];
	return sum / (env.length || 1);
}

export function estimateTempo(
	samples: Float32Array,
	sampleRate: number,
): TempoEstimate {
	const { full: env, low } = onsetEnvelopes(samples, sampleRate);
	if (!hasOnsets(env)) throw new Error("No beat to measure");
	const fps = FRAMES_PER_SECOND;
	const maxLag = Math.min(
		env.length - 1,
		Math.ceil((fps * 60 * 4) / OCTAVE_LOW),
	);
	const acf = autocorrelate(env, maxLag);

	// One octave of candidates, each scored on its beat, half bar, bar and half beat.
	const score = (bpm: number) => {
		const p = (fps * 60) / bpm;
		return (
			sampleAt(acf, p) +
			0.5 * sampleAt(acf, 2 * p) +
			0.25 * sampleAt(acf, 4 * p) +
			0.5 * sampleAt(acf, p / 2)
		);
	};
	let best = OCTAVE_LOW;
	let bestScore = -Infinity;
	for (let bpm = OCTAVE_LOW; bpm < OCTAVE_LOW * 2; bpm += 0.1) {
		const s = score(bpm);
		if (s > bestScore) {
			bestScore = s;
			best = bpm;
		}
	}

	// Silence, or sound with nothing that repeats: any number here would be made up.
	if (!(bestScore > 0)) throw new Error("No beat to measure");

	// Refine on the whole song: a tempo even 1% off drifts out of phase with the beats.
	// Coarse scan then fine 0.01 BPM refinement around the top peaks.
	const envMean = meanOf(env);
	const loBpm = best * 0.98;
	const hiBpm = best * 1.02;
	const coarseStep = 0.08;
	const coarse: { bpm: number; score: number; phase: number }[] = [];
	for (let bpm = loBpm; bpm <= hiBpm + 1e-9; bpm += coarseStep) {
		const f = gridFit(env, (fps * 60) / bpm, envMean);
		coarse.push({ bpm, score: f.score, phase: f.phase });
	}
	coarse.sort((a, b) => b.score - a.score);
	const seeds: number[] = [best];
	for (const c of coarse) {
		if (seeds.length >= 4) break;
		if (seeds.every((s) => Math.abs(s - c.bpm) >= coarseStep * 1.5)) {
			seeds.push(c.bpm);
		}
	}
	let fit = gridFit(env, (fps * 60) / best, envMean);
	let refined = best;
	for (const seed of seeds) {
		const start = Math.max(loBpm, seed - coarseStep * 1.5);
		const end = Math.min(hiBpm, seed + coarseStep * 1.5);
		for (let bpm = start; bpm <= end + 1e-9; bpm += 0.01) {
			const f = gridFit(env, (fps * 60) / bpm, envMean);
			if (f.score > fit.score) {
				fit = f;
				refined = bpm;
			}
		}
	}

	// Hats and snares can out-flux the kick; the beat is whichever half the kick favours.
	const period = (fps * 60) / refined;
	let phase = fit.phase;
	const offbeat = (phase + period / 2) % period;
	if (gridSum(low, period, offbeat) > gridSum(low, period, phase))
		phase = offbeat;

	const beat = 60 / refined;
	const offset = (phase / fps + frameSize(sampleRate) / 2 / sampleRate) % beat;
	return { bpm: refined, offset };
}

/** Music's onsets stand far above the rest of its envelope: across the test songs,
 * three quarters of the frames sit under 7% of the peak. A tone or hiss sits at 18%
 * and up, and any tempo read off it would be made up. */
const MAX_ONSET_FLATNESS = 0.12;

function hasOnsets(env: Float64Array): boolean {
	const n = env.length;
	let peak = 0;
	for (let i = 0; i < n; i++) if (env[i] > peak) peak = env[i];
	if (!(peak > 0)) return false;
	const cutoff = peak * MAX_ONSET_FLATNESS;
	const target = Math.floor(n * 0.75);
	let below = 0;
	for (let i = 0; i < n; i++) {
		if (env[i] <= cutoff) {
			below++;
			if (below > target) return true;
		}
	}
	return false;
}

function gridSum(env: Float64Array, period: number, phase: number): number {
	let sum = 0;
	const limit = env.length - 1;
	for (let t = phase; t < limit; t += period) {
		const i = t | 0;
		const f = t - i;
		sum += env[i] + (env[i + 1] - env[i]) * f;
	}
	return sum;
}

/** How strongly the onsets land on a beat grid of this period, at its best phase. */
export function gridFit(
	env: Float64Array,
	period: number,
	precomputedMean?: number,
): { score: number; phase: number } {
	const mean = precomputedMean ?? meanOf(env);
	const invMean = 1 / (mean || 1);
	const limit = env.length - 1;
	let score = 0;
	let phase = 0;
	for (let p = 0; p < period; p += 0.5) {
		let sum = 0;
		let n = 0;
		for (let t = p; t < limit; t += period, n++) {
			const i = t | 0;
			const f = t - i;
			sum += env[i] + (env[i + 1] - env[i]) * f;
		}
		const s = (sum / (n || 1)) * invMean;
		if (s > score) {
			score = s;
			phase = p;
		}
	}
	return { score, phase };
}
