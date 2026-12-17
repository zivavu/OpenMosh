import { getDecodedAudioBuffer } from "./audio/audio-buffer-cache";
import type { AudioLinkGroup } from "./audio/audio-utils";
import {
	type AudioResponse,
	DEFAULT_AUDIO_RESPONSE,
	resetAutoRange,
} from "./audio/auto-range";
import {
	analyzeFrames,
	applyFrameAudioToEffects,
	FFT_SIZE,
	type FrameAudioData,
	loopAudioBuffer,
	trimAudioBuffer,
} from "./audio/offline-audio";
import { songProfileReady } from "./audio/song-profile";
import { resetSpectrumBars } from "./audio/spectrum-bars";
import { stretchAudioBuffer } from "./audio/time-stretch";
import {
	type MediaChainSource,
	type MediaTimeline,
	type ResolvedMediaLayer,
	resolveMediaLayersAt,
	type SourceEdit,
} from "./media";
import {
	type ResolvedTextLayer,
	resolveTextLayersAt,
	type TextChainSource,
	type TextTimeline,
} from "./text";

/** Replaces the default render for a frame, and composites its own layers. */
export type CustomRender = (
	textLayers: ResolvedTextLayer[],
	mediaLayers: ResolvedMediaLayer[],
) => void;

import type { StreamTargetChunk, VideoCodec } from "mediabunny";
import type { EffectInstance } from "./effects";
import type { CycleClock } from "./effects/cycle";
import { chainAtCycleTime } from "./effects/cycle-links";
import type { GlRenderer } from "./gl/renderer";
import { notifyExportSaved } from "./export-share";
import { downloadFile, exportFileName } from "./utils";
import { openExportFile, removeExportFile } from "./export-files";
import type { VideoContainer } from "./export-format.svelte";
import {
	DEFAULT_EXPORT_QUALITY,
	type ExportQuality,
	targetVideoBitrate,
} from "./export-quality";

const CONTEXT_LOST =
	"The graphics card reset during the export, so it stopped. Try again";

export interface RecordOptions {
	duration: number;
	fps: number;
	canvas: HTMLCanvasElement;
	renderer: GlRenderer;
	effects: EffectInstance[];
	onProgress?: (progress: number) => void;
	/** Called when frame capture is done and finalization (mux, blob) begins. */
	onFinalizing?: () => void;
	/** Something the user should know that doesn't stop the export. */
	onNotice?: (message: string) => void;
	signal?: AbortSignal;
	/** Defaults to WebM. */
	container?: VideoContainer;
	/** Keep the frame's alpha, so what's see-through stays so. WebM only. */
	transparent?: boolean;
	/** Defaults to standard. */
	quality?: ExportQuality;
	/** Decoded to drive effects during recording; it is also muxed. */
	audioFile?: File;
	/** Start of the audio region in seconds, for trimming and effect timing. */
	audioStart?: number;
	/** End time of the audio region in seconds. */
	audioEnd?: number;
	/** Sound already mixed for the export, in place of `audioFile`: `mix` is muxed,
	 * `drive` is what the effects react to. */
	audioMix?: { mix: AudioBuffer | null; drive: AudioBuffer | null };
	/** Called before each frame render, to swap source textures, effects and so on.
	 * Return `true` to skip the default render, or a function to replace it. */
	onBeforeRender?: (
		frameIndex: number,
		time: number,
	) => boolean | void | CustomRender | Promise<boolean | void | CustomRender>;
	/** Used for rendering instead of `effects`, for per-frame effect swapping. */
	effectsRef?: { current: EffectInstance[] };
	/** Per-frame split of the render chain by audio response, set from
	 * `onBeforeRender`; null applies one response to the whole chain. */
	audioGroupsRef?: { current: AudioLinkGroup[] | null };
	loopAudio?: boolean;
	/** Pitch-preserving time-stretch factor for the audio. Defaults to 1. */
	audioSpeed?: number;
	/** Linear gain applied before FFT analysis and muxing. Defaults to 1. */
	normalizeGain?: number;
	/** How band levels are followed and shaped. Must match the preview. */
	audioResponse?: AudioResponse;
	textTimeline?: TextTimeline | null;
	/** Media lanes, resolved per frame on the same clock as the text lanes. */
	mediaTimeline?: MediaTimeline | null;
	/** Per-source edits, for the rate each media clip runs at. */
	sourceEdits?: Record<string, SourceEdit>;
	/** Media lengths, which a bouncing clip turns at. */
	sourceDurations?: Record<string, number>;
	/** Uploads each visible layer's frame; awaited, so the written frame is the one asked for. */
	mediaLayerSink?: ((layers: ResolvedMediaLayer[]) => Promise<void>) | null;
	/** Chain per media clip and frame, the export's own; see recording.ts. */
	mediaChains?: MediaChainSource | null;
	/** The same, per text clip. */
	textChains?: TextChainSource | null;
	/** Added to the frame time to reach the timeline's clock (audio span offset). */
	textTimeOffset?: number;
	/** Frame-time-to-master-clock rate, for sources played back off-speed. */
	textTimeScale?: number;
	/** Song tempo, for beat-synced effects. 0 = unknown, they run free. */
	bpm?: number;
	/** Master-clock second the beat grid starts on (slideshow beat offset). */
	beatOffset?: number;
	/** Runs the chain's cycles on the master clock. Unset leaves them still, as the
	 * slideshow's preview does. */
	cycleClock?: CycleClock | null;
	/** Set false when no effect can read audio links or spectrum bars, skipping full-song FFT. */
	needsAudioAnalysis?: boolean;
}

/** Encoding backend that consumes rendered canvas frames. */
interface FrameSink {
	/** Human-readable backend name for the perf log. */
	label: string;
	/** Capture the current canvas as frame `frameIndex`. Applies its own backpressure. */
	submit(frameIndex: number, time: number): Promise<void> | void;
	/** Wait until every packet is encoded and handed to the muxer, then close. */
	finish(): Promise<void>;
	/** Release resources (idempotent; used on abort/error paths). */
	dispose(): void;
}

function checkAbort(signal?: AbortSignal) {
	if (signal?.aborted)
		throw new DOMException("Recording cancelled", "AbortError");
}

/** `work`, or a rejection as soon as the export is cancelled: a frame stuck on a
 * decoder or a seek mustn't keep Cancel from landing. */
export function untilAborted<T>(
	work: T | Promise<T>,
	signal?: AbortSignal,
): Promise<T> {
	if (!signal) return Promise.resolve(work);
	checkAbort(signal);
	let onAbort = () => {};
	const aborted = new Promise<never>((_, reject) => {
		onAbort = () =>
			reject(new DOMException("Recording cancelled", "AbortError"));
		signal.addEventListener("abort", onAbort, { once: true });
	});
	return Promise.race([work, aborted]).finally(() =>
		signal.removeEventListener("abort", onAbort),
	);
}

function applyFrameAudio(
	effects: EffectInstance[],
	frameAudioData: FrameAudioData[],
	i: number,
	sampleRate: number,
	frameDuration: number,
	response: AudioResponse,
	groups?: AudioLinkGroup[] | null,
	/** Groups that do not change frame to frame, so the caller builds them once. */
	fixedGroups?: AudioLinkGroup[] | null,
): void {
	if (frameAudioData.length === 0) return;
	const frame = frameAudioData[i]!;
	// Each group carries its own response and envelope scope, as the preview's
	// per-frame tick does; the ungrouped case is applied directly.
	if (groups) {
		applyGroups(groups, frame, sampleRate, frameDuration);
	} else {
		applyFrameAudioToEffects(
			effects,
			frame,
			sampleRate,
			FFT_SIZE,
			frameDuration,
			response,
		);
	}
	// Layer chains are their own groups either way: they follow the music regardless.
	if (fixedGroups) applyGroups(fixedGroups, frame, sampleRate, frameDuration);
}

function applyGroups(
	groups: AudioLinkGroup[],
	frame: FrameAudioData,
	sampleRate: number,
	frameDuration: number,
): void {
	for (const g of groups) {
		applyFrameAudioToEffects(
			g.effects,
			frame,
			sampleRate,
			FFT_SIZE,
			frameDuration,
			g.response,
			g.scope,
		);
	}
}

async function prepareFrameAudio(
	audioFile: File,
	duration: number,
	totalFrames: number,
	frameDuration: number,
	audioStart: number,
	audioEnd: number | undefined,
	signal?: AbortSignal,
	loop?: boolean,
	normalizeGain: number = 1.0,
	audioSpeed: number = 1,
	onProgress?: (progress: number) => void,
	analyze = true,
): Promise<{
	frameAudioData: FrameAudioData[];
	sampleRate: number;
	audioBuffer: AudioBuffer;
}> {
	checkAbort(signal);
	const decoded = await untilAborted(getDecodedAudioBuffer(audioFile), signal);
	const end = audioEnd ?? duration;
	// Stretch before looping so the loop length matches the sped-up video span.
	const trimmed = stretchAudioBuffer(
		trimAudioBuffer(decoded, audioStart, end),
		audioSpeed,
	);
	// Scale once before looping instead of scaling both trimmed and the longer tiled buffer.
	if (normalizeGain !== 1.0) {
		for (let ch = 0; ch < trimmed.numberOfChannels; ch++) {
			const data = trimmed.getChannelData(ch);
			for (let i = 0; i < data.length; i++) data[i] *= normalizeGain;
		}
	}
	const audioBuffer = loop ? loopAudioBuffer(trimmed, duration) : trimmed;
	if (!analyze) {
		onProgress?.(1);
		return {
			frameAudioData: [],
			sampleRate: audioBuffer.sampleRate,
			audioBuffer,
		};
	}
	const loopDuration = trimmed.duration;
	const frameTimes = Array.from({ length: totalFrames }, (_, i) => {
		const t = i * frameDuration;
		if (loop && loopDuration > 0) return t % loopDuration;
		return Math.min(t, Math.max(0, loopDuration - 0.001));
	});
	const frameAudioData = await analyzeFrames(
		loop ? trimmed : audioBuffer,
		frameTimes,
		FFT_SIZE,
		onProgress,
		signal,
	);
	return { frameAudioData, sampleRate: audioBuffer.sampleRate, audioBuffer };
}

/** Bytes of captured frames the worker pool may hold in flight. */
const POOL_FRAME_BUDGET = 1024 * 1024 * 1024;

// Blob's ArrayBuffer branch refuses anything over 2 GB, so a long export can't be
// handed to it as one buffer; the muxer's writes land in fixed-size slabs instead.
const SLAB_SIZE = 64 * 1024 * 1024;

/** Where the muxer's bytes land until the export is handed over as a Blob. */
export interface OutputBuffer {
	write(data: Uint8Array, position: number): void | Promise<void>;
	toBlob(type: string): Promise<Blob>;
	/** Throw the partial output away; the export failed or was cancelled. */
	discard(): void;
}

class SlabBuffer implements OutputBuffer {
	private slabs: Uint8Array<ArrayBuffer>[] = [];
	/** Highest byte offset written so far: the final file length. */
	length = 0;

	// Writes are not append-only: the muxer seeks back to patch the header and cues.
	write(data: Uint8Array, position: number) {
		const end = position + data.byteLength;
		while (this.slabs.length * SLAB_SIZE < end) {
			this.slabs.push(new Uint8Array(SLAB_SIZE));
		}
		let offset = position;
		let read = 0;
		while (read < data.byteLength) {
			const slab = this.slabs[Math.floor(offset / SLAB_SIZE)]!;
			const within = offset % SLAB_SIZE;
			const n = Math.min(SLAB_SIZE - within, data.byteLength - read);
			slab.set(data.subarray(read, read + n), within);
			read += n;
			offset += n;
		}
		if (end > this.length) this.length = end;
	}

	async toBlob(type: string): Promise<Blob> {
		const parts: BlobPart[] = [];
		for (let i = 0; i < this.slabs.length; i++) {
			const start = i * SLAB_SIZE;
			if (start >= this.length) break;
			const n = Math.min(SLAB_SIZE, this.length - start);
			const slab = this.slabs[i]!;
			parts.push(n === SLAB_SIZE ? slab : slab.subarray(0, n));
		}
		const blob = new Blob(parts, { type });
		// The Blob owns a copy now; drop ours so the slabs can be collected.
		this.slabs = [];
		return blob;
	}

	discard() {
		this.slabs = [];
	}
}

/** A file in the origin's private storage, so a long export never sits in memory.
 * Null where the browser can't write one; the slabs take over there. */
async function openDiskBuffer(
	kind: "export" | "take" = "export",
): Promise<OutputBuffer | null> {
	const handle = await openExportFile(kind);
	if (!handle || typeof handle.createWritable !== "function") return null;
	try {
		const writable = await handle.createWritable();
		return {
			// Copied: the muxer may reuse the buffer before the queued write runs.
			write: (data, position) =>
				writable.write({ type: "write", position, data: data.slice() }),
			async toBlob(type) {
				await writable.close();
				return new Blob([await handle.getFile()], { type });
			},
			discard() {
				void writable
					.abort()
					.catch(() => {})
					.then(() => removeExportFile(handle));
			},
		};
	} catch {
		void removeExportFile(handle);
		return null;
	}
}

/** Where a muxer's bytes go: a file on disk where the browser allows, else memory. */
export async function openOutputBuffer(
	kind: "export" | "take" = "export",
): Promise<OutputBuffer> {
	return (await openDiskBuffer(kind)) ?? new SlabBuffer();
}

async function encodeVideo(opts: RecordOptions): Promise<Blob> {
	const mb = await import("./video/mediabunny-encode");

	const {
		duration,
		fps,
		canvas,
		renderer,
		effects,
		onProgress,
		onFinalizing,
		onNotice,
		signal,
		container = "webm",
		transparent = false,
		quality = DEFAULT_EXPORT_QUALITY,
		audioFile,
		audioStart = 0,
		audioEnd,
		audioMix,
		onBeforeRender,
		effectsRef,
		audioGroupsRef,
		loopAudio,
		normalizeGain = 1.0,
		audioSpeed = 1,
		audioResponse = DEFAULT_AUDIO_RESPONSE,
		textTimeline = null,
		mediaTimeline = null,
		sourceEdits,
		sourceDurations,
		mediaLayerSink = null,
		mediaChains = null,
		textChains = null,
		textTimeOffset = 0,
		cycleClock = null,
		textTimeScale = 1,
		bpm = 0,
		beatOffset = 0,
		needsAudioAnalysis = true,
	} = opts;
	const totalFrames = Math.ceil(duration * fps);
	const frameDuration = 1 / fps;

	// 4:2:0 video encoders reject odd frame sizes; drop a pixel rather than fail.
	const evenW = Math.max(2, canvas.width & ~1);
	const evenH = Math.max(2, canvas.height & ~1);
	if (evenW !== canvas.width || evenH !== canvas.height) {
		renderer.resize(evenW, evenH);
	}

	let audioBufferForMux: AudioBuffer | null = null;
	let frameAudioData: FrameAudioData[] = [];
	let audioSampleRate = 0;
	// The links and bars read the song's profile; the preview's must be in first.
	if (needsAudioAnalysis) await untilAborted(songProfileReady(), signal);

	if (audioMix) {
		audioBufferForMux = audioMix.mix;
		const drive = needsAudioAnalysis ? audioMix.drive : null;
		if (drive) {
			const last = Math.max(0, drive.duration - 0.001);
			const frameTimes = Array.from({ length: totalFrames }, (_, i) =>
				Math.min(i * frameDuration, last),
			);
			frameAudioData = await analyzeFrames(
				drive,
				frameTimes,
				FFT_SIZE,
				(p) => onProgress?.(p * 0.15),
				signal,
			);
			audioSampleRate = drive.sampleRate;
		} else {
			onProgress?.(0.15);
		}
		// Release drive buffer as soon as analysis finishes so it isn't held through video encode.
		audioMix.drive = null;
	} else if (audioFile) {
		const audio = await prepareFrameAudio(
			audioFile,
			duration,
			totalFrames,
			frameDuration,
			audioStart,
			audioEnd,
			signal,
			loopAudio,
			normalizeGain,
			audioSpeed,
			(p) => onProgress?.(p * 0.15),
			needsAudioAnalysis,
		);
		audioBufferForMux = audio.audioBuffer;
		frameAudioData = audio.frameAudioData;
		audioSampleRate = audio.sampleRate;
	}

	checkAbort(signal);
	const mp4 = container === "mp4";
	const keepAlpha = transparent && !mp4;
	// Moov at the end: the target seeks, so nothing is held in memory for fast start.
	const outputFormat = mp4
		? new mb.Mp4OutputFormat({ fastStart: false })
		: new mb.WebMOutputFormat();

	const containerCodecs = outputFormat.getSupportedVideoCodecs();

	// Prefer a hardware encoder (VP9/AV1 on most modern GPUs): far faster than software VP8.
	// MP4 sticks to H.264, the one codec every player and upload site takes. Alpha rides
	// beside VP9 or VP8 in WebM, the pair browsers play see-through.
	const hwOrder: VideoCodec[] = mp4
		? ["avc"]
		: keepAlpha
			? ["vp9"]
			: ["vp9", "av1"];
	const swOrder: VideoCodec[] = mp4
		? ["avc"]
		: keepAlpha
			? ["vp9", "vp8"]
			: ["vp8", "vp9", "av1"];
	const hwCandidates = hwOrder.filter((c) => containerCodecs.includes(c));
	const swCandidates = swOrder.filter((c) => containerCodecs.includes(c));
	const size = { width: canvas.width, height: canvas.height };
	const pickCodec = async (bitrate: number) => {
		for (const codec of hwCandidates) {
			const ok = await mb.canEncodeVideo(codec, {
				...size,
				bitrate,
				hardwareAcceleration: "prefer-hardware",
			});
			if (ok) return { codec, hardware: true };
		}
		const codec = await mb.getFirstEncodableVideoCodec(swCandidates, {
			...size,
			bitrate,
		});
		return codec ? { codec, hardware: false } : null;
	};

	let bitrate = targetVideoBitrate(quality, size.width, size.height, fps);
	let picked = await pickCodec(bitrate);
	// An encoder may cap its rate below what High or Max asks for.
	if (!picked && quality !== DEFAULT_EXPORT_QUALITY) {
		bitrate = targetVideoBitrate(
			DEFAULT_EXPORT_QUALITY,
			size.width,
			size.height,
			fps,
		);
		picked = await pickCodec(bitrate);
		if (picked) {
			onNotice?.(
				"This browser can't encode at that quality, so this video uses Standard.",
			);
		}
	}
	const selectedCodec = picked?.codec ?? null;
	const hardware = picked?.hardware ?? false;

	if (!selectedCodec) {
		throw new Error(
			`This browser can't encode ${container.toUpperCase()} video. ` +
				`Tried ${swCandidates.join(", ")}. Try another browser.`,
		);
	}

	checkAbort(signal);
	const buffer = await openOutputBuffer();
	// Chunked so the muxer batches its writes instead of calling us per packet.
	const target = new mb.StreamTarget(
		new WritableStream<StreamTargetChunk>({
			write(chunk) {
				return buffer.write(chunk.data, chunk.position);
			},
		}),
		{ chunked: true },
	);
	const output = new mb.Output({ format: outputFormat, target });

	const wantsAudioTrack = audioBufferForMux != null;
	// Progress tracks encoded frames, not submitted ones (the real bottleneck).
	const reportEncoded = (frames: number) => {
		// Audio analysis gets the first 15% of the bar; encoding fills the rest.
		onProgress?.(Math.min(0.15 + (frames / totalFrames) * 0.85, 1));
	};

	const makeCanvasSink = (): FrameSink => {
		let resolveFirstPacket: (() => void) | null = null;
		const firstPacket = new Promise<void>((r) => (resolveFirstPacket = r));
		// videoSource.add() resolves on hand-off, not completion, so it is no backpressure:
		// submitting as fast as we render outruns the encoder and exhausts GPU memory.
		const MAX_BACKLOG = 16;
		/** Frames the encoder is done with: every one up to its newest packet. A realtime
		 * encoder may drop a frame, which then never gets a packet of its own. */
		let encodedThrough = 0;
		let resolveWait: (() => void) | null = null;
		let rejectWait: ((reason?: unknown) => void) | null = null;
		const notifyPacket = () => {
			resolveWait?.();
			resolveWait = null;
			rejectWait = null;
		};
		const abortWait = (reason?: unknown) => {
			rejectWait?.(reason);
			resolveWait = null;
			rejectWait = null;
		};
		let activeReject: ((reason?: unknown) => void) | null = null;
		const cancelActive = (reason: unknown) => {
			const r = activeReject;
			activeReject = null;
			r?.(reason);
		};
		const onAbort = () => {
			const err = new DOMException("Recording cancelled", "AbortError");
			cancelActive(err);
			abortWait(err);
		};
		signal?.addEventListener("abort", onAbort, { once: true });
		const videoSource = new mb.CanvasSource(canvas, {
			codec: selectedCodec,
			bitrate,
			...(keepAlpha && { alpha: "keep" as const }),
			...(hardware
				? { hardwareAcceleration: "prefer-hardware" as const }
				: { latencyMode: "realtime" as const }),
			onEncodedPacket: (packet) => {
				resolveFirstPacket?.();
				resolveFirstPacket = null;
				const frame = Math.round(packet.timestamp * fps);
				encodedThrough = Math.max(encodedThrough, frame + 1);
				reportEncoded(encodedThrough);
				notifyPacket();
			},
		});
		output.addVideoTrack(
			videoSource,
			keepAlpha ? { canBeTransparent: true } : undefined,
		);
		const queue: Promise<void>[] = [];
		let queueError: Error | null = null;
		const guard = <T>(p: Promise<T>): Promise<T> => {
			if (queueError) return Promise.reject(queueError);
			if (signal?.aborted) {
				return Promise.reject(
					new DOMException("Recording cancelled", "AbortError"),
				);
			}
			return new Promise<T>((resolve, reject) => {
				activeReject = reject;
				p.then(
					(v) => {
						if (activeReject === reject) activeReject = null;
						resolve(v);
					},
					(e) => {
						if (activeReject === reject) activeReject = null;
						reject(e);
					},
				);
			});
		};
		return {
			label: hardware ? "hardware" : "software",
			async submit(frameIndex, time) {
				if (queueError) throw queueError;
				checkAbort(signal);
				const addPromise = videoSource.add(time, frameDuration);
				queue.push(addPromise);
				addPromise.catch((err) => {
					if (queueError) return;
					queueError = err instanceof Error ? err : new Error(String(err));
					cancelActive(queueError);
					abortWait(queueError);
				});
				// Chromium hardware encoders can emit frame 1 as the keyframe with frame 0 as a
				// delta after it, which the muxer rejects; hold frame 1 until frame 0's packet is out.
				if (frameIndex === 0) {
					let timer: ReturnType<typeof setTimeout> | null = null;
					await guard(
						Promise.race([
							firstPacket,
							new Promise<void>((r) => {
								timer = setTimeout(r, 1000);
							}),
						]),
					).finally(() => {
						if (timer !== null) clearTimeout(timer);
					});
				}
				if (queue.length >= 8) {
					await guard(queue.shift()!);
				}
				while (frameIndex - encodedThrough > MAX_BACKLOG) {
					checkAbort(signal);
					if (queueError) throw queueError;
					await guard(
						new Promise<void>((resolve, reject) => {
							resolveWait = resolve;
							rejectWait = reject;
						}),
					);
				}
			},
			async finish() {
				try {
					await Promise.all(queue);
				} finally {
					signal?.removeEventListener("abort", onAbort);
					queue.length = 0;
					videoSource.close();
				}
			},
			dispose() {
				signal?.removeEventListener("abort", onAbort);
				videoSource.close();
			},
		};
	};

	// Software encoding is single-pipeline per encoder, so a pool of worker-thread VP8
	// encoders scales with CPU cores; chunks go round-robin, each with a forced keyframe.
	const makePoolSink = async (): Promise<FrameSink> => {
		const { EncoderPool } = await import("./encode-pool/encode-pool");
		if (!EncoderPool.isSupported())
			throw new Error("Workers or WebCodecs unavailable");
		const CHUNK_SIZE = 24;
		// Every worker can hold a chunk of full-size frames at once; past the budget, fewer
		// workers, and at sizes where even two won't fit, the single encoder instead.
		const chunkBytes = CHUNK_SIZE * canvas.width * canvas.height * 4;
		const workerCount = Math.min(
			4,
			Math.max(2, Math.floor((navigator.hardwareConcurrency || 8) / 4)),
			Math.max(1, Math.ceil(totalFrames / CHUNK_SIZE)),
			Math.floor(POOL_FRAME_BUDGET / chunkBytes),
		);
		if (workerCount < 2)
			throw new Error("Too short, or too big, for the encode pool");
		let packetSource: InstanceType<typeof mb.EncodedVideoPacketSource>;
		let drain: Promise<void> = Promise.resolve();
		let drainDepth = 0;
		let drainError: unknown = null;
		let drainWaiter: (() => void) | null = null;
		const wakeDrain = () => {
			if (drainWaiter && drainDepth < CHUNK_SIZE) {
				const w = drainWaiter;
				drainWaiter = null;
				w();
			}
		};
		let first = true;
		let encoded = 0;
		const pool = new EncoderPool({
			config: {
				codec: "vp8",
				width: canvas.width,
				height: canvas.height,
				bitrate,
				latencyMode: "realtime",
			},
			workerCount,
			chunkSize: CHUNK_SIZE,
			onPacket: (p) => {
				const meta = first
					? {
							decoderConfig: p.decoderConfig ?? {
								codec: "vp8",
								codedWidth: canvas.width,
								codedHeight: canvas.height,
							},
						}
					: undefined;
				first = false;
				drainDepth++;
				drain = drain
					.then(() =>
						packetSource.add(
							new mb.EncodedPacket(p.data, p.type, p.timestamp, p.duration),
							meta,
						),
					)
					.then(
						() => {
							drainDepth--;
							reportEncoded(++encoded);
							wakeDrain();
						},
						(err) => {
							drainDepth--;
							drainError = err;
							wakeDrain();
						},
					);
			},
		});
		// Init before adding the track: on worker failure we fall back to the canvas sink.
		await pool.init();
		// A frame parked on a full pool would otherwise only notice Cancel once a slot freed.
		const onPoolAbort = () =>
			pool.abort(new DOMException("Recording cancelled", "AbortError"));
		signal?.addEventListener("abort", onPoolAbort, { once: true });
		packetSource = new mb.EncodedVideoPacketSource("vp8");
		output.addVideoTrack(packetSource);
		return {
			label: `worker-pool x${workerCount}`,
			async submit(frameIndex, time) {
				if (drainError) throw drainError;
				if (drainDepth >= CHUNK_SIZE) {
					await untilAborted(
						new Promise<void>((r) => {
							drainWaiter = r;
						}),
						signal,
					);
				}
				if (drainError) throw drainError;
				await pool.submit(canvas, frameIndex, time, frameDuration);
			},
			async finish() {
				try {
					await pool.flush();
					await drain;
					if (drainError) throw drainError;
				} finally {
					signal?.removeEventListener("abort", onPoolAbort);
					packetSource.close();
					pool.dispose();
				}
			},
			dispose() {
				signal?.removeEventListener("abort", onPoolAbort);
				pool.dispose();
			},
		};
	};

	// From here on a failure must release the encoders and the partial file.
	let sink: FrameSink | null = null;
	let finished = false;
	try {
		// The pool's encoders drop alpha.
		if (!hardware && selectedCodec === "vp8" && !keepAlpha) {
			try {
				sink = await makePoolSink();
			} catch {
				sink = makeCanvasSink();
			}
		} else {
			sink = makeCanvasSink();
		}

		// The track is added before start, its data after.
		let audioSource: InstanceType<typeof mb.AudioBufferSource> | null = null;
		if (wantsAudioTrack && audioBufferForMux) {
			const supportedAudio = outputFormat.getSupportedAudioCodecs();
			const preferredAudio = mp4
				? (["aac"] as const)
				: (["opus", "vorbis"] as const);
			const audioCandidates = preferredAudio.filter((c) =>
				supportedAudio.includes(c),
			);
			const audioConfig = {
				numberOfChannels: audioBufferForMux.numberOfChannels,
				sampleRate: audioBufferForMux.sampleRate,
				bitrate: 256_000,
			};
			let audioCodec = await mb.getFirstEncodableAudioCodec(
				audioCandidates,
				audioConfig,
			);
			// Chrome on Linux has no native AAC encoder; a WASM one stands in.
			if (!audioCodec && mp4) {
				const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
				registerAacEncoder();
				audioCodec = await mb.getFirstEncodableAudioCodec(
					audioCandidates,
					audioConfig,
				);
			}
			if (audioCodec) {
				audioSource = new mb.AudioBufferSource({
					codec: audioCodec,
					bitrate: 256_000,
				});
				output.addAudioTrack(audioSource);
			} else {
				onNotice?.(
					"This browser can't encode audio, so this video will be silent.",
				);
			}
		}

		await output.start();

		if (audioSource && audioBufferForMux) {
			await audioSource.add(audioBufferForMux);
			audioSource.close();
		}
		// Release the decoded PCM buffer before video encoding allocates frames.
		audioBufferForMux = null;
		if (audioMix) audioMix.mix = null;

		// Otherwise the output's first seconds depend on where the preview was scrubbed.
		resetAutoRange();
		resetSpectrumBars();

		// One shared abort promise for the whole frame loop instead of per-frame listeners.
		let onLoopAbort: (() => void) | null = null;
		const loopAborted: Promise<never> | null = signal
			? new Promise<never>((_, reject) => {
					const onAbort = () =>
						reject(new DOMException("Recording cancelled", "AbortError"));
					if (signal.aborted) onAbort();
					else {
						onLoopAbort = onAbort;
						signal.addEventListener("abort", onAbort, { once: true });
					}
				})
			: null;
		const raceAbort = <T>(work: T | Promise<T>): T | Promise<T> => {
			if (!loopAborted) return work;
			if (!(work instanceof Promise)) {
				checkAbort(signal);
				return work;
			}
			return Promise.race([work, loopAborted]);
		};
		const hasFrameAudio = frameAudioData.length > 0;

		try {
			for (let i = 0; i < totalFrames; i++) {
				checkAbort(signal);

				const time = i * frameDuration;
				const before = onBeforeRender?.(i, time);
				const skipRender =
					before instanceof Promise ? await raceAbort(before) : before;
				const renderEffects = effectsRef ? effectsRef.current : effects;
				const clockTime = textTimeOffset + time * textTimeScale;
				const beat = bpm > 0 ? ((clockTime - beatOffset) * bpm) / 60 : null;
				const textLayers = textTimeline
					? resolveTextLayersAt(
							textTimeline,
							clockTime,
							textChains ?? undefined,
							beat,
							bpm,
						)
					: [];
				const mediaLayers = mediaTimeline
					? resolveMediaLayersAt(
							mediaTimeline,
							clockTime,
							sourceEdits,
							mediaChains ?? undefined,
							sourceDurations,
						)
					: [];
				if (mediaLayers.length > 0 && mediaLayerSink) {
					const sinkRes = mediaLayerSink(mediaLayers);
					if (sinkRes instanceof Promise) await raceAbort(sinkRes);
				}
				if (hasFrameAudio) {
					// The layers' chains are per clip, so they are read off the resolved layers every
					// frame; the lane is the scope, so one lane's smoothing never steps another's.
					let layerGroups: AudioLinkGroup[] | null = null;
					if (mediaLayers.length > 0 || textLayers.length > 0) {
						layerGroups = [];
						for (let m = 0; m < mediaLayers.length; m++) {
							const l = mediaLayers[m];
							layerGroups.push({
								scope: l.laneId,
								effects: l.effects,
								response: l.response ?? audioResponse,
							});
						}
						for (let t = 0; t < textLayers.length; t++) {
							const l = textLayers[t];
							layerGroups.push({
								scope: l.laneId,
								effects: l.effects,
								response: audioResponse,
							});
						}
					}
					applyFrameAudio(
						renderEffects,
						frameAudioData,
						i,
						audioSampleRate,
						frameDuration,
						audioResponse,
						audioGroupsRef?.current,
						layerGroups,
					);
				}
				// The bars read this straight off the GPU, so push the same bins the preview would.
				renderer.setSpectrum(
					hasFrameAudio ? (frameAudioData[i]?.frequencyData ?? null) : null,
					time,
					audioSampleRate,
				);
				// Beat-synced effects read the grid off the same master clock the text lanes do.
				renderer.setBeat(beat, bpm / 60);
				if (typeof skipRender === "function")
					skipRender(textLayers, mediaLayers);
				else if (!skipRender) {
					renderer.render(
						cycleClock
							? chainAtCycleTime(renderEffects, clockTime, cycleClock)
							: renderEffects,
						time,
						textLayers,
						[],
						mediaLayers,
					);
				}
				// The preview rebuilds onto a fresh context, but this export's frames are gone.
				if (renderer.contextLost) throw new Error(CONTEXT_LOST);
				await sink.submit(i, time);
			}
		} finally {
			if (signal && onLoopAbort)
				signal.removeEventListener("abort", onLoopAbort);
		}

		// Free per-frame FFT buffers before muxing and final blob assembly.
		frameAudioData.length = 0;
		// Encoders flush their remaining pipeline here; packet callbacks drive progress to 100%.
		await sink.finish();
		checkAbort(signal);
		await output.finalize();
		checkAbort(signal);
		finished = true;
	} finally {
		sink?.dispose();
		if (!finished) {
			// Releases the encoders now rather than whenever they're collected.
			void output.cancel().catch(() => {});
			buffer.discard();
		}
	}

	onProgress?.(1);
	// Let the UI paint "Creating file..." before blocking on blob creation.
	// setTimeout keeps exports alive in background tabs, where rAF doesn't fire.
	onFinalizing?.();
	await new Promise<void>((r) => setTimeout(r, 0));

	const blob = await buffer.toBlob(mp4 ? "video/mp4" : "video/webm");
	// Cancel stays honoured while the file is written: nothing downloads, nothing stays.
	if (signal?.aborted) buffer.discard();
	checkAbort(signal);
	return blob;
}

export async function recordVideo(opts: RecordOptions): Promise<Blob> {
	return encodeVideo(opts);
}

export function downloadBlob(blob: Blob, ext: string, title?: string) {
	const name = exportFileName(title, ext);
	downloadFile(blob, name);
	notifyExportSaved(blob, name, ext);
}
