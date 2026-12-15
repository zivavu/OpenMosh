<script lang="ts">
	import {
		DEFAULT_AUDIO_RESPONSE,
		dropAutoRangeScope,
		followerTaus,
		rideExponent,
		type AudioResponse,
	} from "../../audio/auto-range";
	import { bandKey, bandRideLevel } from "../../audio/audio-utils";
	import { FREQ_PRESETS, generateId } from "../../effects/types";
	import { onFrame } from "../../frame-loop";
	import { onScreen } from "../../actions/on-screen";

	interface Props {
		data: Uint8Array;
		sampleRate: number;
		binCount: number;
		freqMin: number;
		freqMax: number;
		/** The response this link is modulated through. Drives both how fast the bars move
		 * and the level read-out, so the display shows what the parameter rides. */
		response?: AudioResponse;
		width?: number;
		height?: number;
	}

	let {
		data,
		sampleRate,
		binCount,
		freqMin,
		freqMax,
		response = DEFAULT_AUDIO_RESPONSE,
		width = 200,
		height = 48,
	}: Props = $props();

	let canvasEl = $state<HTMLCanvasElement | undefined>(undefined);
	let seen = true;

	const DRAW_INTERVAL_MS = 1000 / 60;

	// Capped at 16 kHz like the presets; above it is MP3/AAC lowpass dead zone.
	const AXIS_MIN_HZ = FREQ_PRESETS.full.min;
	const AXIS_MAX_HZ = FREQ_PRESETS.full.max;

	/** Envelope state for the read-out lives in the same keyed store the real modulation
	 * uses, under this display's own scope, so it never steps the band a parameter rides. */
	const previewScope = `spectrum-preview-${generateId()}`;

	function hzToBin(hz: number): number {
		return (hz / sampleRate) * binCount * 2;
	}

	/** Log axis: constant ratio per bar, so every octave gets equal width. */
	function barFreq(t: number): number {
		return AXIS_MIN_HZ * (AXIS_MAX_HZ / AXIS_MIN_HZ) ** t;
	}

	function freqToX(hz: number, w: number): number {
		const t =
			Math.log(Math.max(hz, AXIS_MIN_HZ) / AXIS_MIN_HZ) /
			Math.log(AXIS_MAX_HZ / AXIS_MIN_HZ);
		return Math.max(0, Math.min(1, t)) * w;
	}

	/** Interpolated bin value, for bars narrower than one bin. */
	function sampleBin(pos: number): number {
		const clamped = Math.max(0, Math.min(binCount - 1, pos));
		const i = Math.floor(clamped);
		const frac = clamped - i;
		const a = data[i] ?? 0;
		const b = data[Math.min(binCount - 1, i + 1)] ?? 0;
		return a + (b - a) * frac;
	}

	/** The number the linked parameter is riding this frame, as
	 * `applyVolumeLinksToEffects` works it out. */
	function modulationLevel(dt: number): number {
		if (!sampleRate || !data.length) return 0;
		return (
			bandRideLevel(
				bandKey(previewScope, freqMin, freqMax),
				data,
				0,
				sampleRate,
				binCount * 2,
				freqMin,
				freqMax,
				dt,
				response,
			) ** rideExponent(response.punch)
		);
	}

	$effect(() => {
		const canvas = canvasEl;
		if (!canvas || !data.length) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;
		const w = width;
		const h = height;
		const bars = 64;
		const barW = w / bars;
		const loHz = new Float32Array(bars);
		const hiHz = new Float32Array(bars);
		const bFirst = new Int32Array(bars);
		const bLast = new Int32Array(bars);
		const bMid = new Float32Array(bars);
		for (let i = 0; i < bars; i++) {
			loHz[i] = barFreq(i / bars);
			hiHz[i] = barFreq((i + 1) / bars);
			const b0 = hzToBin(loHz[i]);
			const b1 = hzToBin(hiHz[i]);
			bFirst[i] = Math.floor(b0);
			bLast[i] = Math.min(binCount - 1, Math.floor(b1));
			bMid[i] = (b0 + b1) / 2;
		}
		// The analyser hands out raw bins, so the bars move here on the band follower's
		// rise and fall.
		const shown = new Float32Array(bars);
		let lastFrame = performance.now();
		let settled = false;
		let lastFreqMin = -1;
		let lastFreqMax = -1;

		function draw() {
			if (!canvas || !ctx || !seen) return;
			const now = performance.now();
			// Slack so a 60 Hz display, whose frames jitter around the interval, skips none.
			if (now - lastFrame < DRAW_INTERVAL_MS - 2) return;
			const rangeChanged = freqMin !== lastFreqMin || freqMax !== lastFreqMax;
			if (settled && !rangeChanged) {
				let anySignal = false;
				for (let b = 0; b < data.length; b++) {
					if (data[b] !== 0) {
						anySignal = true;
						break;
					}
				}
				if (!anySignal) {
					lastFrame = now;
					return;
				}
			}
			const dt = Math.min((now - lastFrame) / 1000, 0.25);
			lastFrame = now;
			lastFreqMin = freqMin;
			lastFreqMax = freqMax;
			const { attack, release } = followerTaus(response.smoothing);
			const attackK = attack === 0 ? 1 : 1 - Math.exp(-dt / attack);
			const releaseK = release === 0 ? 1 : 1 - Math.exp(-dt / release);
			ctx.fillStyle = "#1a1a1a";
			ctx.fillRect(0, 0, w, h);
			let maxShown = 0;
			let maxPeak = 0;
			for (let i = 0; i < bars; i++) {
				const first = bFirst[i];
				const last = bLast[i];
				// Peak, not mean: high bars span hundreds of bins and averaging buries
				// every transient in the noise floor around it.
				let peak: number;
				if (last <= first) {
					peak = sampleBin(bMid[i]);
				} else {
					peak = 0;
					for (let b = first < 0 ? 0 : first; b <= last; b++) {
						if (data[b] > peak) peak = data[b];
					}
				}
				if (peak > maxPeak) maxPeak = peak;
				const k = peak >= shown[i] ? attackK : releaseK;
				shown[i] = shown[i] + (peak - shown[i]) * k;
				if (shown[i] > maxShown) maxShown = shown[i];
				const level = shown[i] / 255;
				const inRange = hiHz[i] >= freqMin && loHz[i] <= freqMax;
				ctx.fillStyle = inRange
					? "rgba(120, 180, 255, 0.8)"
					: "rgba(80, 80, 80, 0.9)";
				const barH = Math.max(2, level * h * 0.9);
				ctx.fillRect(i * barW, h - barH, barW - 1, barH);
			}

			// The modulation read-out, over the band it is measured from. Drawn last
			// so it reads on top of the spectrum rather than behind it.
			const x0 = freqToX(freqMin, w);
			const x1 = freqToX(freqMax, w);
			const mod = modulationLevel(dt);
			const y = h - mod * h * 0.9;
			ctx.fillStyle = "rgba(110, 231, 192, 0.16)";
			ctx.fillRect(x0, y, Math.max(1, x1 - x0), h - y);
			ctx.fillStyle = "#6ee7c0";
			ctx.fillRect(x0, Math.min(h - 2, y - 1), Math.max(1, x1 - x0), 2);
			settled = maxPeak === 0 && maxShown < 0.1 && mod < 0.001;
		}
		return onFrame("draw", draw);
	});

	$effect(() => () => dropAutoRangeScope(previewScope));
</script>

<canvas
	bind:this={canvasEl}
	{@attach onScreen((inView) => (seen = inView))}
	class="spectrum-canvas"
	{width}
	{height}
	aria-label="Frequency spectrum and modulation level"
></canvas>

<style>
	.spectrum-canvas {
		display: block;
		border-radius: 4px;
		background: var(--surface);
	}
</style>
