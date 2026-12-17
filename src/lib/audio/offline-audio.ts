import type { EffectInstance } from "../effects";
import { applyVolumeLinksToEffects } from "./audio-utils";
import type { AudioResponse } from "./auto-range";

import { SPECTRUM_MAX_DB, SPECTRUM_MIN_DB } from "./spectrum-scale";

export { SPECTRUM_MAX_DB, SPECTRUM_MIN_DB };

export const FFT_SIZE = 2048;

let sharedDecodeCtx: AudioContext | null = null;

function decodeContext(): AudioContext {
	if (!sharedDecodeCtx || sharedDecodeCtx.state === "closed") {
		sharedDecodeCtx = new AudioContext();
		void sharedDecodeCtx.suspend().catch(() => {});
	}
	return sharedDecodeCtx;
}

export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
	const arrayBuffer = await file.arrayBuffer();
	const ctx = decodeContext();
	return ctx.decodeAudioData(arrayBuffer);
}

/** Yield a macrotask without setTimeout(0)'s 4 ms foreground / 1 s background clamp. */
function yieldMacrotask(): Promise<void> {
	if (typeof MessageChannel === "undefined") {
		return new Promise((r) => setTimeout(r, 0));
	}
	return new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => {
			port1.close();
			port2.close();
			resolve();
		};
		port2.postMessage(null);
	});
}

/** Samples in [start, end] seconds, as a new AudioBuffer. */
export function trimAudioBuffer(
	buffer: AudioBuffer,
	start: number,
	end: number,
): AudioBuffer {
	const sampleRate = buffer.sampleRate;
	const startSample = Math.max(0, Math.floor(start * sampleRate));
	const endSample = Math.min(buffer.length, Math.ceil(end * sampleRate));
	// An AudioBuffer can't be empty; a span that holds no samples keeps one silent one.
	const length = Math.max(1, endSample - startSample);

	const trimmed = new AudioBuffer({
		numberOfChannels: buffer.numberOfChannels,
		length,
		sampleRate,
	});

	for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
		const src = buffer.getChannelData(ch);
		trimmed.getChannelData(ch).set(src.subarray(startSample, endSample));
	}
	return trimmed;
}

/** Tile `buffer` to fill `targetDuration` seconds by looping its content. */
export function loopAudioBuffer(
	buffer: AudioBuffer,
	targetDuration: number,
): AudioBuffer {
	const sampleRate = buffer.sampleRate;
	const srcLength = buffer.length;
	const dstLength = Math.ceil(targetDuration * sampleRate);
	const looped = new AudioBuffer({
		numberOfChannels: buffer.numberOfChannels,
		length: dstLength,
		sampleRate,
	});

	// Nothing to tile: an empty source would spin the copy loop forever.
	if (srcLength === 0) return looped;

	for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
		const src = buffer.getChannelData(ch);
		const dst = looped.getChannelData(ch);
		// Whole copies of the source at a time, so the tail is the only partial one.
		for (let off = 0; off < dstLength; off += srcLength) {
			dst.set(src.subarray(0, Math.min(srcLength, dstLength - off)), off);
		}
	}
	return looped;
}

export interface FrameAudioData {
	volumeLevel: number;
	frequencyData: Uint8Array;
}

interface RealFftTables {
	half: number;
	bitRev: Uint32Array;
	wReal: Float32Array;
	wImag: Float32Array;
	rReal: Float32Array;
	rImag: Float32Array;
}

const realFftTables = new Map<number, RealFftTables>();
const blackmanWindows = new Map<number, Float32Array>();

function getRealFftTables(n: number): RealFftTables {
	let tables = realFftTables.get(n);
	if (tables) return tables;
	const half = n >> 1;
	const log2m = Math.round(Math.log2(half));
	const bitRev = new Uint32Array(half);
	for (let i = 0; i < half; i++) {
		let j = 0;
		let x = i;
		for (let b = 0; b < log2m; b++) {
			j = (j << 1) | (x & 1);
			x >>= 1;
		}
		bitRev[i] = j;
	}
	const wReal = new Float32Array(half - 1);
	const wImag = new Float32Array(half - 1);
	let idx = 0;
	for (let len = 2; len <= half; len <<= 1) {
		const angle = (-2 * Math.PI) / len;
		const h = len >> 1;
		for (let j = 0; j < h; j++) {
			wReal[idx] = Math.cos(angle * j);
			wImag[idx] = Math.sin(angle * j);
			idx++;
		}
	}
	const rReal = new Float32Array(half);
	const rImag = new Float32Array(half);
	const rAngle = (-2 * Math.PI) / n;
	for (let k = 0; k < half; k++) {
		rReal[k] = Math.cos(rAngle * k);
		rImag[k] = Math.sin(rAngle * k);
	}
	tables = { half, bitRev, wReal, wImag, rReal, rImag };
	realFftTables.set(n, tables);
	return tables;
}

/**
 * The Blackman window AnalyserNode applies (a0 .42, a1 .5, a2 .08, over N). Its
 * coherent gain differs from a Hann window's by ~1.5 dB, a constant preview/export offset.
 */
function getBlackmanWindow(n: number): Float32Array {
	let w = blackmanWindows.get(n);
	if (!w) {
		w = new Float32Array(n);
		for (let i = 0; i < n; i++) {
			w[i] =
				0.42 -
				0.5 * Math.cos((2 * Math.PI * i) / n) +
				0.08 * Math.cos((4 * Math.PI * i) / n);
		}
		blackmanWindows.set(n, w);
	}
	return w;
}

/** In-place real-input radix-2 FFT via N/2 complex FFT; outputs squared magnitudes
 * in magSq[0..fftSize/2 - 1]. `real` holds even samples, `imag` holds odd samples. */
function realFftMagSq(
	real: Float32Array,
	imag: Float32Array,
	magSq: Float32Array,
	tables: RealFftTables,
): void {
	const { half, bitRev, wReal, wImag, rReal, rImag } = tables;
	for (let i = 0; i < half; i++) {
		const j = bitRev[i];
		if (i < j) {
			const tReal = real[i];
			real[i] = real[j];
			real[j] = tReal;
			const tImag = imag[i];
			imag[i] = imag[j];
			imag[j] = tImag;
		}
	}

	// Stage len = 2: twiddle is (1, 0), no multiplies needed.
	for (let i = 0; i < half; i += 2) {
		const r0 = real[i];
		const i0 = imag[i];
		const r1 = real[i + 1];
		const i1 = imag[i + 1];
		real[i] = r0 + r1;
		imag[i] = i0 + i1;
		real[i + 1] = r0 - r1;
		imag[i + 1] = i0 - i1;
	}
	// Stage len = 4: twiddles are (1, 0) and (0, -1), no multiplies needed.
	if (half >= 4) {
		for (let i = 0; i < half; i += 4) {
			const r0 = real[i];
			const i0 = imag[i];
			const r2 = real[i + 2];
			const i2 = imag[i + 2];
			real[i] = r0 + r2;
			imag[i] = i0 + i2;
			real[i + 2] = r0 - r2;
			imag[i + 2] = i0 - i2;

			const r1 = real[i + 1];
			const i1 = imag[i + 1];
			const r3 = real[i + 3];
			const i3 = imag[i + 3];
			// (r3 + j*i3) * (0 - j) = i3 - j*r3
			real[i + 1] = r1 + i3;
			imag[i + 1] = i1 - r3;
			real[i + 3] = r1 - i3;
			imag[i + 3] = i1 + r3;
		}
	}

	let stageBase = 3;
	for (let len = 8; len <= half; len <<= 1) {
		const h = len >> 1;
		for (let i = 0; i < half; i += len) {
			for (let j = 0; j < h; j++) {
				const idx1 = i + j;
				const idx2 = idx1 + h;
				const wr = wReal[stageBase + j];
				const wi = wImag[stageBase + j];
				const uReal = real[idx1];
				const uImag = imag[idx1];
				const r2 = real[idx2];
				const i2 = imag[idx2];
				const vReal = r2 * wr - i2 * wi;
				const vImag = r2 * wi + i2 * wr;
				real[idx1] = uReal + vReal;
				imag[idx1] = uImag + vImag;
				real[idx2] = uReal - vReal;
				imag[idx2] = uImag - vImag;
			}
		}
		stageBase += h;
	}

	const dc = real[0] + imag[0];
	magSq[0] = dc * dc;
	const quarter = half >> 1;
	for (let k = 1; k <= quarter; k++) {
		const kp = half - k;
		const zrk = real[k];
		const zik = imag[k];
		const zrp = real[kp];
		const zip = imag[kp];
		const er = 0.5 * (zrk + zrp);
		const ei = 0.5 * (zik - zip);
		const or = 0.5 * (zik + zip);
		const oi = -0.5 * (zrk - zrp);
		const wr = rReal[k];
		const wi = rImag[k];
		const tr = wr * or - wi * oi;
		const ti = wr * oi + wi * or;
		const xr = er + tr;
		const xi = ei + ti;
		magSq[k] = xr * xr + xi * xi;
		if (kp !== k) {
			const xr2 = er - tr;
			const xi2 = ti - ei;
			magSq[kp] = xr2 * xr2 + xi2 * xi2;
		}
	}
}

interface AnalysisScratch {
	real: Float32Array;
	imag: Float32Array;
	magSq: Float32Array;
	tables: RealFftTables;
	logScale: number;
	logBias: number;
	minMagSq: number;
	maxMagSq: number;
}

/** One frame's analysis at time t (seconds): RMS volume and frequency bins (0-255). */
function computeFrameAnalysis(
	mono: Float32Array,
	length: number,
	sampleRate: number,
	timeSeconds: number,
	fftSize: number,
	scratch: AnalysisScratch,
	windowCurve: Float32Array,
): FrameAudioData {
	const half = fftSize >> 1;
	const frameStartSample = Math.max(
		0,
		Math.floor(timeSeconds * sampleRate) - half,
	);
	const frameEndSample = Math.min(length, frameStartSample + fftSize);
	const actualLength = frameEndSample - frameStartSample;

	let sumSq = 0;
	const real = scratch.real;
	const imag = scratch.imag;
	if (actualLength < fftSize) {
		real.fill(0);
		imag.fill(0);
	}
	const pairs = actualLength >> 1;
	for (let i = 0; i < pairs; i++) {
		const j = i << 1;
		const s0 = mono[frameStartSample + j];
		const s1 = mono[frameStartSample + j + 1];
		real[i] = s0 * windowCurve[j];
		imag[i] = s1 * windowCurve[j + 1];
		sumSq += s0 * s0 + s1 * s1;
	}
	if (actualLength & 1) {
		const j = actualLength - 1;
		const s0 = mono[frameStartSample + j];
		real[pairs] = s0 * windowCurve[j];
		sumSq += s0 * s0;
	}
	const volumeLevel =
		actualLength > 0 ? Math.min(1, Math.sqrt(sumSq / actualLength)) : 0;

	const magSq = scratch.magSq;
	realFftMagSq(real, imag, magSq, scratch.tables);

	// Same dB scale as AnalyserNode.getByteFrequencyData: dB = 10*log10(mag^2 / fftSize^2),
	// mapped from the analysers' dB window to [0, 255].
	const { logScale, logBias, minMagSq, maxMagSq } = scratch;
	const frequencyData = new Uint8Array(half);
	for (let i = 0; i < half; i++) {
		const m2 = magSq[i];
		if (m2 <= minMagSq) {
			frequencyData[i] = 0;
		} else if (m2 >= maxMagSq) {
			frequencyData[i] = 255;
		} else {
			frequencyData[i] = Math.round(Math.log(m2) * logScale + logBias);
		}
	}

	return { volumeLevel, frequencyData };
}

/** Pre-compute analysis for each frame timestamp, yielding to the event loop every
 * few frames so the UI can paint progress instead of freezing. */
export async function analyzeFrames(
	buffer: AudioBuffer,
	frameTimes: number[],
	fftSize: number = FFT_SIZE,
	onProgress?: (progress: number) => void,
	signal?: AbortSignal,
): Promise<FrameAudioData[]> {
	signal?.throwIfAborted();
	const numChannels = buffer.numberOfChannels;
	const length = buffer.length;
	let mono: Float32Array;
	if (numChannels <= 1) {
		mono = buffer.getChannelData(0);
	} else {
		mono = new Float32Array(length);
		const invCh = 1 / numChannels;
		if (numChannels === 2) {
			const c0 = buffer.getChannelData(0);
			const c1 = buffer.getChannelData(1);
			for (let i = 0; i < length; i++) mono[i] = (c0[i] + c1[i]) * 0.5;
		} else {
			for (let ch = 0; ch < numChannels; ch++) {
				const c = buffer.getChannelData(ch);
				for (let i = 0; i < length; i++) mono[i] += c[i];
			}
			for (let i = 0; i < length; i++) mono[i] *= invCh;
		}
	}
	const sampleRate = buffer.sampleRate;
	const windowCurve = getBlackmanWindow(fftSize);
	const half = fftSize >> 1;
	const dbRange = SPECTRUM_MAX_DB - SPECTRUM_MIN_DB;
	const logScale = (255 * 10 * Math.LOG10E) / dbRange;
	const logBias =
		(255 * (-20 * Math.log10(fftSize) - SPECTRUM_MIN_DB)) / dbRange;
	const minMagSq = (fftSize * 10 ** (SPECTRUM_MIN_DB / 20)) ** 2;
	const maxMagSq = (fftSize * 10 ** (SPECTRUM_MAX_DB / 20)) ** 2;
	const scratch: AnalysisScratch = {
		real: new Float32Array(half),
		imag: new Float32Array(half),
		magSq: new Float32Array(half),
		tables: getRealFftTables(fftSize),
		logScale,
		logBias,
		minMagSq,
		maxMagSq,
	};
	const results: FrameAudioData[] = new Array(frameTimes.length);
	const SLICE_MS = 12;
	let sliceStart = performance.now();
	for (let i = 0; i < frameTimes.length; i++) {
		results[i] = computeFrameAnalysis(
			mono,
			length,
			sampleRate,
			frameTimes[i],
			fftSize,
			scratch,
			windowCurve,
		);
		if ((i & 31) === 31 && i < frameTimes.length - 1) {
			const now = performance.now();
			if (now - sliceStart >= SLICE_MS) {
				onProgress?.(i / frameTimes.length);
				await yieldMacrotask();
				signal?.throwIfAborted();
				sliceStart = performance.now();
			}
		}
	}
	onProgress?.(1);
	return results;
}

/** Apply pre-computed frame audio to effects' volume-linked params, in place. */
export function applyFrameAudioToEffects(
	effects: EffectInstance[],
	frameData: FrameAudioData,
	sampleRate: number,
	fftSize: number,
	frameDuration: number,
	response: AudioResponse,
	scope: string = "",
): void {
	applyVolumeLinksToEffects(
		effects,
		frameData.volumeLevel,
		frameData.frequencyData,
		sampleRate,
		fftSize,
		frameDuration,
		response,
		scope,
	);
}
