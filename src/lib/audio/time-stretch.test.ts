import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { stretchAudioBuffer } from "./time-stretch";

/** Bun has no Web Audio; the stretch only needs the buffer itself. */
class FakeAudioBuffer {
	readonly sampleRate: number;
	readonly length: number;
	readonly numberOfChannels: number;
	readonly #data: Float32Array[];
	constructor(o: {
		numberOfChannels: number;
		length: number;
		sampleRate: number;
	}) {
		this.sampleRate = o.sampleRate;
		this.length = o.length;
		this.numberOfChannels = o.numberOfChannels;
		this.#data = Array.from(
			{ length: o.numberOfChannels },
			() => new Float32Array(o.length),
		);
	}
	getChannelData(ch: number) {
		return this.#data[ch];
	}
}

const global = globalThis as Record<string, unknown>;
const hadAudioBuffer = "AudioBuffer" in global;
beforeAll(() => {
	if (!hadAudioBuffer) global.AudioBuffer = FakeAudioBuffer;
});
afterAll(() => {
	if (!hadAudioBuffer) delete global.AudioBuffer;
});

const RATE = 8000;

function tone(hz: number, seconds: number, channels = 1): AudioBuffer {
	const buffer = new AudioBuffer({
		numberOfChannels: channels,
		length: Math.round(RATE * seconds),
		sampleRate: RATE,
	});
	for (let ch = 0; ch < channels; ch++) {
		const data = buffer.getChannelData(ch);
		for (let i = 0; i < data.length; i++) {
			data[i] = 0.8 * Math.sin((2 * Math.PI * hz * i) / RATE);
		}
	}
	return buffer;
}

/** Rising zero crossings per second: a pure tone's frequency. */
function pitchOf(buffer: AudioBuffer): number {
	const data = buffer.getChannelData(0);
	let rises = 0;
	for (let i = 1; i < data.length; i++) {
		if (data[i - 1] < 0 && data[i] >= 0) rises++;
	}
	return rises / (buffer.length / buffer.sampleRate);
}

function peak(buffer: AudioBuffer): number {
	return buffer.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
}

describe("stretchAudioBuffer", () => {
	test("hands back the same buffer at normal speed or when empty", () => {
		const buffer = tone(440, 0.5);
		expect(stretchAudioBuffer(buffer, 1)).toBe(buffer);
		const empty = new AudioBuffer({
			numberOfChannels: 1,
			length: 0,
			sampleRate: RATE,
		});
		expect(stretchAudioBuffer(empty, 2)).toBe(empty);
	});

	test("sped up or slowed down, the length scales by the rate", () => {
		const buffer = tone(440, 2);
		expect(stretchAudioBuffer(buffer, 2).length).toBe(8000);
		expect(stretchAudioBuffer(buffer, 0.5).length).toBe(32000);
		expect(stretchAudioBuffer(buffer, 1.5).length).toBe(10667);
	});

	test("keeps the pitch", () => {
		const buffer = tone(440, 2);
		for (const rate of [0.5, 0.75, 1.5, 2]) {
			expect(pitchOf(stretchAudioBuffer(buffer, rate))).toBeCloseTo(440, -1);
		}
	});

	test("the crossfades don't make it louder", () => {
		for (const rate of [0.5, 2]) {
			expect(peak(stretchAudioBuffer(tone(440, 2), rate))).toBeLessThanOrEqual(
				0.8 + 1e-6,
			);
		}
	});

	test("stereo channels stay in step", () => {
		const out = stretchAudioBuffer(tone(300, 1, 2), 1.7);
		expect(out.numberOfChannels).toBe(2);
		expect(out.getChannelData(1)).toEqual(out.getChannelData(0));
	});

	test("a clip too short to overlap is resampled to the right length", () => {
		const short = tone(440, 0.05);
		const out = stretchAudioBuffer(short, 2);
		expect(out.length).toBe(200);
		expect(out.getChannelData(0)[10]).toBe(short.getChannelData(0)[20]);
	});
});
