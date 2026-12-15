import type {
	Input,
	InputAudioTrack,
	InputVideoTrack,
	VideoSampleSink,
} from "mediabunny";
import { decoderOptions } from "./decoder-options";
import { uprightFrame } from "./upright";

export const sleep = (ms: number) =>
	new Promise<void>((r) => setTimeout(r, ms));

/** Decode-ahead queue depth; absorbs consumer/decoder cadence mismatch. */
export const QUEUE_DEPTH = 8;

/** Frames every queue has produced, for the preview's FPS overlay. */
export const decodeStats = { frames: 0 };

export interface DecodableVideo {
	/** Kept open so callers can reach other tracks (e.g. the audio track). */
	input: Input;
	track: InputVideoTrack;
	sink: VideoSampleSink;
}

export interface PlayableVideo extends DecodableVideo {
	duration: number;
	width: number;
	height: number;
}

/** Open a file's primary video track for WebCodecs decoding, or null when it
 * can't drive that path. Frames come out through uprightFrame. */
export async function openDecodableVideo(
	file: File,
): Promise<DecodableVideo | null> {
	let input: Input | null = null;
	try {
		const mb = await import("./mediabunny-decode");
		input = new mb.Input({
			source: new mb.BlobSource(file),
			formats: mb.VIDEO_FORMATS,
		});
		const track = await input.getPrimaryVideoTrack();
		if (track && (await track.canDecode())) {
			return {
				input,
				track,
				sink: new mb.VideoSampleSink(track, decoderOptions(track)),
			};
		}
	} catch {
		// Not a video this path can decode.
	}
	input?.dispose();
	return null;
}

/** As openDecodableVideo, plus the dimensions and duration a player needs. */
export async function openPlayableVideo(
	file: File,
): Promise<PlayableVideo | null> {
	const opened = await openDecodableVideo(file);
	if (!opened) return null;
	try {
		const duration = await opened.track.computeDuration();
		const width = opened.track.displayWidth;
		const height = opened.track.displayHeight;
		if (Number.isFinite(duration) && duration > 0 && width > 0 && height > 0) {
			return { ...opened, duration, width, height };
		}
	} catch {
		// Unreadable duration; the <video> element takes it.
	}
	opened.input.dispose();
	return null;
}

/** Open a file's primary audio track. The caller owns the input and disposes it. */
export async function openAudioTrack(
	file: File,
): Promise<{ input: Input; track: InputAudioTrack } | null> {
	try {
		const mb = await import("./mediabunny-decode");
		const input = new mb.Input({
			source: new mb.BlobSource(file),
			formats: mb.MEDIA_FORMATS,
		});
		const track = await input.getPrimaryAudioTrack();
		if (!track || !(await track.canDecode())) {
			input.dispose();
			return null;
		}
		return { input, track };
	} catch {
		return null;
	}
}

/** A bounded queue of decoded frames fed by a decode pump, drained synchronously
 * by a render loop. Timestamps are seconds; handed-out frames are the caller's. */
export interface FrameQueue {
	/** True once the source is exhausted. */
	readonly done: boolean;
	readonly started: boolean;
	readonly size: number;
	/** Timestamp of the newest decoded frame, i.e. how far ahead the decoder is. */
	readonly head: number;
	/** Frames landed since creation, for a decode rate. */
	readonly received: number;
	/** (Re)start decoding from `startTime` (optionally stopping at `endTime`), dropping anything queued. */
	start(startTime: number, endTime?: number): void;
	/** Newest frame due at `t`; older due frames are dropped so a lagging consumer
	 * catches up. */
	takeDue(t: number): VideoFrame | null;
	/** Queue head regardless of timestamp; null when empty. */
	takeHead(): VideoFrame | null;
	/** Resolves when a frame lands, the stream finishes, or timeoutMs elapses. */
	waitForUpdate?(timeoutMs?: number): Promise<void>;
	dispose(): void;
}

/** Main-thread decode pump feeding a bounded ready-queue, the fallback where the
 * worker path can't be used; it parks while full, woken by the next take. */
export class SampleQueue implements FrameQueue {
	#sink: VideoSampleSink;
	#depth: number;
	#frames: VideoFrame[] = [];
	/** Bumping cancels the in-flight pump loop. */
	#genId = 0;
	#started = false;
	#done = false;
	#disposed = false;
	#head = 0;
	#received = 0;
	/** Resolver for a pump parked on a full queue; null when it isn't parked. */
	#room: (() => void) | null = null;
	#waiters: (() => void)[] = [];
	#iter: AsyncGenerator<unknown, void, unknown> | null = null;

	constructor(sink: VideoSampleSink, depth = QUEUE_DEPTH) {
		this.#sink = sink;
		this.#depth = depth;
	}

	get done() {
		return this.#done;
	}

	get started() {
		return this.#started;
	}

	get size() {
		return this.#frames.length;
	}

	get head() {
		return this.#head;
	}

	get received() {
		return this.#received;
	}

	start(startTime: number, endTime?: number) {
		this.#stopIter();
		this.#clear();
		this.#started = true;
		void this.#pump(startTime, endTime);
	}

	takeDue(t: number): VideoFrame | null {
		let chosen: VideoFrame | null = null;
		while (this.#frames.length > 0 && this.#frames[0].timestamp <= t * 1e6) {
			chosen?.close();
			chosen = this.#frames.shift()!;
		}
		if (chosen) this.#wake();
		return chosen;
	}

	takeHead(): VideoFrame | null {
		const frame = this.#frames.shift() ?? null;
		if (frame) this.#wake();
		return frame;
	}

	waitForUpdate(timeoutMs?: number): Promise<void> {
		if (this.#disposed || this.#done) return Promise.resolve();
		return new Promise<void>((resolve) => {
			let timer: ReturnType<typeof setTimeout> | null = null;
			const done = () => {
				if (timer !== null) {
					clearTimeout(timer);
					timer = null;
				}
				const idx = this.#waiters.indexOf(done);
				if (idx !== -1) this.#waiters.splice(idx, 1);
				resolve();
			};
			this.#waiters.push(done);
			if (timeoutMs !== undefined) timer = setTimeout(done, timeoutMs);
		});
	}

	dispose() {
		this.#disposed = true;
		this.#genId++;
		this.#stopIter();
		this.#clear();
		this.#notify();
	}

	#stopIter() {
		const iter = this.#iter;
		if (!iter) return;
		this.#iter = null;
		void iter.return().catch(() => {});
	}

	#notify() {
		if (this.#waiters.length === 0) return;
		const list = this.#waiters.splice(0);
		for (const fn of list) fn();
	}

	#clear() {
		for (const frame of this.#frames) frame.close();
		this.#frames = [];
		// Also wakes a parked pump so it notices its generation was retired.
		this.#wake();
	}

	/** Let a parked pump re-check for room. */
	#wake() {
		const resume = this.#room;
		if (!resume) return;
		this.#room = null;
		resume();
	}

	async #pump(startTime: number, endTime?: number) {
		const id = ++this.#genId;
		this.#done = false;
		this.#head = startTime;
		const iter = this.#sink.samples(startTime, endTime);
		this.#iter = iter;
		try {
			for await (const sample of iter) {
				while (
					id === this.#genId &&
					!this.#disposed &&
					this.#frames.length >= this.#depth
				) {
					// Parked until a consumer frees a slot; a paused preview waits here indefinitely.
					await new Promise<void>((resolve) => (this.#room = resolve));
				}
				if (id !== this.#genId || this.#disposed) {
					sample.close();
					return;
				}
				this.#head = sample.timestamp;
				this.#received++;
				decodeStats.frames++;
				const frame = await uprightFrame(sample);
				if (id !== this.#genId || this.#disposed) {
					frame.close();
					return;
				}
				this.#frames.push(frame);
				this.#notify();
			}
			if (id === this.#genId) {
				this.#done = true;
				this.#notify();
			}
		} catch {
			// Decode failure mid-stream: keep the last good frame on screen
			if (id === this.#genId) {
				this.#done = true;
				this.#notify();
			}
		} finally {
			if (this.#iter === iter) this.#iter = null;
		}
	}
}

/** Decode a full audio track into a single AudioBuffer for Web Audio playback. */
export async function decodeAudioTrackToBuffer(
	track: InputAudioTrack,
): Promise<AudioBuffer | null> {
	const { AudioBufferSink } = await import("./mediabunny-decode");
	const duration = await track.computeDuration();
	if (!Number.isFinite(duration) || duration <= 0) return null;

	// Rate/channels come from the first decoded chunk, not container metadata: mediabunny
	// reads HE-AAC's rate as half the real output (SBR) and 1 channel (PS).
	let out: AudioBuffer | null = null;
	let outChannels: Float32Array[] | null = null;
	let sampleRate = 0;
	let channels = 0;
	let length = 0;

	const sink = new AudioBufferSink(track);
	for await (const { buffer, timestamp } of sink.buffers()) {
		if (!out) {
			sampleRate = buffer.sampleRate;
			channels = buffer.numberOfChannels;
			if (!sampleRate || !channels) return null;
			length = Math.ceil(duration * sampleRate);
			out = new AudioBuffer({ numberOfChannels: channels, length, sampleRate });
			outChannels = Array.from({ length: channels }, (_, ch) =>
				out!.getChannelData(ch),
			);
		}
		const offset = Math.round(timestamp * sampleRate);
		if (offset >= length) break;
		const room = length - offset;
		for (let ch = 0; ch < channels; ch++) {
			const src = buffer.getChannelData(
				Math.min(ch, buffer.numberOfChannels - 1),
			);
			outChannels![ch].set(
				src.length > room ? src.subarray(0, room) : src,
				offset,
			);
		}
	}
	return out;
}
